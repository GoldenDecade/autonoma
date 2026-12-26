import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { logger as rootLogger } from "@autonoma/logger";

const CONNECT_TIMEOUT_MS = 30_000;
const TLS_HANDSHAKE_TIMEOUT_MS = 30_000;
const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([101, 204, 205, 304]);

class ProxyTransportError extends Error {
    constructor(message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = "ProxyTransportError";
    }
}

function isNullBodyStatus(status: number): boolean {
    return NULL_BODY_STATUSES.has(status);
}

function isSupportedProtocol(protocol: string): boolean {
    return protocol === "http:" || protocol === "https:";
}

function stripIpv6Brackets(hostname: string): string {
    if (hostname.startsWith("[") && hostname.endsWith("]")) {
        return hostname.slice(1, -1);
    }
    return hostname;
}

function isPrivateOrLocalIpv4(ip: string): boolean {
    const parts = ip.split(".").map((segment) => Number.parseInt(segment, 10));
    if (parts.length !== 4 || parts.some((octet) => !Number.isFinite(octet) || octet < 0 || octet > 255)) {
        return false;
    }

    const first = parts[0];
    const second = parts[1];
    if (first == null || second == null) return false;
    if (first === 0 || first === 10 || first === 127) return true;
    if (first === 169 && second === 254) return true;
    if (first === 172 && second >= 16 && second <= 31) return true;
    if (first === 192 && second === 168) return true;
    return false;
}

function parseMappedIpv4FromIpv6(host: string): string | undefined {
    const lower = host.toLowerCase();
    const dotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(lower);
    const dottedIp = dotted?.[1];
    if (dottedIp != null && net.isIPv4(dottedIp)) {
        return dottedIp;
    }

    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
    const hiPart = hex?.[1];
    const loPart = hex?.[2];
    if (hiPart != null && loPart != null) {
        const hi = Number.parseInt(hiPart, 16);
        const lo = Number.parseInt(loPart, 16);
        return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }

    return undefined;
}

function isPrivateOrLocalHostname(rawHostname: string): boolean {
    const host = stripIpv6Brackets(rawHostname.toLowerCase()).replace(/\.$/, "");
    if (host.length === 0) return true;
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
        return true;
    }

    const mappedV4 = parseMappedIpv4FromIpv6(host);
    if (mappedV4 != null) return isPrivateOrLocalIpv4(mappedV4);
    if (net.isIPv4(host)) return isPrivateOrLocalIpv4(host);

    if (net.isIPv6(host)) {
        if (host === "::1" || host === "::" || host === "0:0:0:0:0:0:0:1" || host === "0:0:0:0:0:0:0:0") {
            return true;
        }
        const firstSegment = host.split(":")[0];
        const firstHextet = Number.parseInt(firstSegment != null && firstSegment.length > 0 ? firstSegment : "0", 16);
        if (Number.isFinite(firstHextet)) {
            if ((firstHextet & 0xfe00) === 0xfc00) return true;
            if ((firstHextet & 0xffc0) === 0xfe80) return true;
        }
    }

    return false;
}

function safeDecode(value: string): string {
    const logger = rootLogger.child({ name: "proxy-fetch" });
    try {
        return decodeURIComponent(value);
    } catch (error) {
        logger.debug("Failed to decode proxy credential component", { err: error });
        return value;
    }
}

function proxyDisplay(proxy: URL): string {
    const defaultPort = proxy.protocol === "https:" ? "443" : "80";
    const port = proxy.port.length > 0 ? proxy.port : defaultPort;
    return `${proxy.hostname}:${port}`;
}

function sanitizeProxyError(error: unknown, proxy: URL): string {
    const raw = error instanceof Error ? error.message : String(error);
    let cleaned = raw.replace(/\/\/[^/\s@]+@/g, "//***@");
    for (const rawCred of [proxy.username, proxy.password]) {
        if (rawCred.length === 0) continue;
        if (rawCred.length >= 3) cleaned = cleaned.split(rawCred).join("***");
        const decoded = safeDecode(rawCred);
        if (decoded.length >= 3) cleaned = cleaned.split(decoded).join("***");
    }
    return cleaned;
}

function buildProxyAuthHeader(proxy: URL): string | undefined {
    if (proxy.username.length === 0 && proxy.password.length === 0) return undefined;
    const user = safeDecode(proxy.username);
    const pass = safeDecode(proxy.password);
    return `Basic ${Buffer.from(`${user}:${pass}`, "utf8").toString("base64")}`;
}

function buildAbortError(signal?: AbortSignal): Error {
    const reason: unknown = signal?.reason;
    if (reason instanceof Error) return reason;
    if (typeof reason === "string" && reason.length > 0) return new Error(reason);
    return new DOMException("The operation was aborted.", "AbortError");
}

function normalizeBody(body: BodyInit | null | undefined, headers: Headers): Buffer | undefined {
    if (body == null) return undefined;
    if (typeof body === "string") return Buffer.from(body, "utf8");
    if (Buffer.isBuffer(body)) return body;
    if (body instanceof ArrayBuffer) return Buffer.from(body);
    if (ArrayBuffer.isView(body)) {
        return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    }
    if (body instanceof URLSearchParams) {
        if (!headers.has("content-type")) {
            headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
        }
        return Buffer.from(body.toString(), "utf8");
    }
    throw new TypeError("Unsupported request body type for proxy fetch transport");
}

function headersToRecord(headers: Headers): Record<string, string> {
    const out: Record<string, string> = {};
    headers.forEach((value, key) => {
        out[key] = value;
    });
    return out;
}

function toWebResponse(res: http.IncomingMessage, signal?: AbortSignal): Response {
    const status = res.statusCode ?? 502;
    const statusText = res.statusMessage ?? "";
    const headers = new Headers();
    const raw = res.rawHeaders;
    for (let i = 0; i < raw.length - 1; i += 2) {
        const key = raw[i];
        const value = raw[i + 1];
        if (key != null && value != null) {
            headers.append(key, value);
        }
    }

    if (isNullBodyStatus(status)) {
        res.resume();
        return new Response(undefined, { status, statusText, headers });
    }

    let detachAbort = () => {};
    if (signal != null) {
        const onAbort = () => {
            if (!res.destroyed) res.destroy(buildAbortError(signal));
        };
        if (signal.aborted) {
            res.destroy(buildAbortError(signal));
        } else {
            signal.addEventListener("abort", onAbort, { once: true });
            detachAbort = () => {
                signal.removeEventListener("abort", onAbort);
            };
            res.once("end", detachAbort);
            res.once("close", detachAbort);
            res.once("error", detachAbort);
        }
    }

    let streamClosed = false;
    const bodyStream = new ReadableStream<Uint8Array>({
        start(controller) {
            res.on("data", (chunk: Buffer | string) => {
                if (streamClosed) return;
                const bytes =
                    typeof chunk === "string" ? new Uint8Array(Buffer.from(chunk, "utf8")) : new Uint8Array(chunk);
                controller.enqueue(bytes);
                if (controller.desiredSize != null && controller.desiredSize <= 0) {
                    res.pause();
                }
            });
            res.once("end", () => {
                if (streamClosed) return;
                streamClosed = true;
                detachAbort();
                controller.close();
            });
            res.once("error", (error) => {
                if (streamClosed) return;
                streamClosed = true;
                detachAbort();
                controller.error(error);
            });
        },
        pull() {
            if (!streamClosed) res.resume();
        },
        cancel(reason) {
            streamClosed = true;
            detachAbort();
            const err = reason instanceof Error ? reason : undefined;
            if (!res.destroyed) res.destroy(err);
        },
    });

    return new Response(bodyStream, { status, statusText, headers });
}

interface NormalizedRequest {
    url: string;
    method: string;
    headers: Headers;
    bodyBuf?: Buffer;
    signal?: AbortSignal;
}

function resolveInputUrl(input: RequestInfo | URL): string {
    if (typeof input === "string") return input;
    if (input instanceof URL) return input.toString();
    return input.url;
}

async function normalizeRequest(input: RequestInfo | URL, init?: RequestInit): Promise<NormalizedRequest> {
    const url = resolveInputUrl(input);
    const requestObj = input instanceof Request ? input : undefined;
    const method = (init?.method ?? requestObj?.method ?? "GET").toUpperCase();
    const headers = new Headers(requestObj?.headers);
    if (init?.headers != null) {
        new Headers(init.headers).forEach((value, key) => {
            headers.set(key, value);
        });
    }
    if (!headers.has("accept-encoding")) {
        headers.set("accept-encoding", "identity");
    }

    const rawBody =
        init?.body !== undefined
            ? init.body
            : requestObj != null && requestObj.body != null
              ? await requestObj.arrayBuffer()
              : undefined;
    const bodyBuf = normalizeBody(rawBody, headers);
    if (bodyBuf != null && !headers.has("content-length")) {
        headers.set("content-length", String(bodyBuf.byteLength));
    }

    const rawSignal = init?.signal ?? requestObj?.signal;
    const signal = rawSignal != null ? rawSignal : undefined;

    return { url, method, headers, bodyBuf, signal };
}

function fetchHttpViaProxy(target: URL, proxy: URL, reqInfo: NormalizedRequest): Promise<Response> {
    const { method, headers, bodyBuf, signal } = reqInfo;
    if (signal?.aborted === true) {
        return Promise.reject(buildAbortError(signal));
    }

    const defaultProxyPort = proxy.protocol === "https:" ? 443 : 80;
    const proxyPort = proxy.port.length > 0 ? Number.parseInt(proxy.port, 10) : defaultProxyPort;
    const proxyHost = stripIpv6Brackets(proxy.hostname);
    const proxyAuth = buildProxyAuthHeader(proxy);
    const proxyLabel = proxyDisplay(proxy);
    const proxyClient = proxy.protocol === "https:" ? https : http;

    return new Promise<Response>((resolve, reject) => {
        let settled = false;
        let responseStarted = false;
        let connectTimer: ReturnType<typeof setTimeout> | undefined;

        const outHeaders = headersToRecord(headers);
        if (!headers.has("host")) outHeaders.host = target.host;
        if (proxyAuth != null) outHeaders["proxy-authorization"] = proxyAuth;

        let req: http.ClientRequest | undefined;

        const cleanup = () => {
            if (connectTimer != null) {
                clearTimeout(connectTimer);
                connectTimer = undefined;
            }
            signal?.removeEventListener("abort", onAbort);
        };

        const fail = (error: unknown) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(error);
        };

        const onAbort = () => {
            req?.destroy();
            fail(buildAbortError(signal));
        };

        req = proxyClient.request(
            {
                hostname: proxyHost,
                port: proxyPort,
                method,
                path: target.toString(),
                headers: outHeaders,
                agent: false,
            },
            (res) => {
                responseStarted = true;
                if (settled) {
                    res.destroy();
                    return;
                }
                settled = true;
                cleanup();
                resolve(toWebResponse(res, signal));
            },
        );

        connectTimer = setTimeout(() => {
            if (responseStarted || settled) return;
            req?.destroy();
            fail(new ProxyTransportError(`Proxy connect timeout after ${CONNECT_TIMEOUT_MS}ms (${proxyLabel})`));
        }, CONNECT_TIMEOUT_MS);
        connectTimer.unref?.();

        req.once("socket", (socket) => {
            socket.once("connect", () => {
                if (connectTimer != null) {
                    clearTimeout(connectTimer);
                    connectTimer = undefined;
                }
            });
        });

        req.once("error", (error) => {
            if (signal?.aborted === true) {
                fail(buildAbortError(signal));
                return;
            }
            if (!responseStarted) {
                fail(
                    new ProxyTransportError(
                        `Proxy request failed (${proxyLabel}): ${sanitizeProxyError(error, proxy)}`,
                        { cause: error },
                    ),
                );
                return;
            }
            fail(new Error(`Proxied request failed: ${sanitizeProxyError(error, proxy)}`, { cause: error }));
        });

        signal?.addEventListener("abort", onAbort, { once: true });
        if (bodyBuf != null) req.write(bodyBuf);
        req.end();
    });
}

function fetchHttpsViaProxy(target: URL, proxy: URL, reqInfo: NormalizedRequest): Promise<Response> {
    const { method, headers, bodyBuf, signal } = reqInfo;
    if (signal?.aborted === true) {
        return Promise.reject(buildAbortError(signal));
    }

    const defaultProxyPort = proxy.protocol === "https:" ? 443 : 80;
    const proxyPort = proxy.port.length > 0 ? Number.parseInt(proxy.port, 10) : defaultProxyPort;
    const proxyHost = stripIpv6Brackets(proxy.hostname);
    const proxyAuth = buildProxyAuthHeader(proxy);
    const proxyLabel = proxyDisplay(proxy);
    const proxyClient = proxy.protocol === "https:" ? https : http;
    const targetPort = target.port.length > 0 ? Number.parseInt(target.port, 10) : 443;
    const plainHost = stripIpv6Brackets(target.hostname);
    const connectHost = `${target.hostname}:${targetPort}`;

    return new Promise<Response>((resolve, reject) => {
        let settled = false;
        let tunnelEstablished = false;
        let connectTimer: ReturnType<typeof setTimeout> | undefined;
        let tlsTimer: ReturnType<typeof setTimeout> | undefined;
        let tunnelSocket: net.Socket | undefined;
        let tunnelAgent: https.Agent | undefined;
        let innerReq: http.ClientRequest | undefined;
        let tlsSocket: tls.TLSSocket | undefined;

        const outHeaders = headersToRecord(headers);
        delete outHeaders["proxy-authorization"];
        if (!headers.has("host")) outHeaders.host = target.host;

        const connectHeaders: Record<string, string> = { Host: connectHost };
        if (proxyAuth != null) connectHeaders["Proxy-Authorization"] = proxyAuth;

        const cleanup = () => {
            if (connectTimer != null) {
                clearTimeout(connectTimer);
                connectTimer = undefined;
            }
            if (tlsTimer != null) {
                clearTimeout(tlsTimer);
                tlsTimer = undefined;
            }
            signal?.removeEventListener("abort", onAbort);
        };

        const destroyAll = () => {
            innerReq?.destroy();
            tunnelAgent?.destroy();
            tlsSocket?.destroy();
            tunnelSocket?.destroy();
            connectReq.destroy();
        };

        const fail = (error: unknown) => {
            if (settled) return;
            settled = true;
            cleanup();
            destroyAll();
            reject(error);
        };

        const onAbort = () => {
            fail(buildAbortError(signal));
        };

        const connectReq = proxyClient.request({
            hostname: proxyHost,
            port: proxyPort,
            method: "CONNECT",
            path: connectHost,
            headers: connectHeaders,
            agent: false,
        });

        connectTimer = setTimeout(() => {
            if (tunnelEstablished || settled) return;
            fail(new ProxyTransportError(`Proxy CONNECT timeout after ${CONNECT_TIMEOUT_MS}ms (${proxyLabel})`));
        }, CONNECT_TIMEOUT_MS);
        connectTimer.unref?.();

        connectReq.once("error", (error) => {
            if (signal?.aborted === true) {
                fail(buildAbortError(signal));
                return;
            }
            fail(
                new ProxyTransportError(`Proxy CONNECT failed (${proxyLabel}): ${sanitizeProxyError(error, proxy)}`, {
                    cause: error,
                }),
            );
        });

        connectReq.once("response", (res) => {
            res.resume();
            fail(new ProxyTransportError(`Proxy rejected CONNECT with HTTP ${res.statusCode ?? 0} (${proxyLabel})`));
        });

        connectReq.once("connect", (proxyRes, socket, head) => {
            tunnelSocket = socket;
            socket.setNoDelay(true);
            if (connectTimer != null) {
                clearTimeout(connectTimer);
                connectTimer = undefined;
            }
            if (signal?.aborted === true) {
                fail(buildAbortError(signal));
                return;
            }
            if (proxyRes.statusCode !== 200) {
                socket.destroy();
                fail(
                    new ProxyTransportError(
                        `Proxy rejected CONNECT with HTTP ${proxyRes.statusCode ?? 0} (${proxyLabel})`,
                    ),
                );
                return;
            }

            tunnelEstablished = true;
            if (head.length > 0) socket.unshift(head);

            // Use a dedicated non-keepAlive Agent whose createConnection wraps the CONNECT socket
            // so Node never pools or reuses a single-use tunnel across requests.
            tunnelAgent = new https.Agent({ keepAlive: false });
            tunnelAgent.createConnection = () => {
                const tlsOptions: tls.ConnectionOptions =
                    net.isIP(plainHost) !== 0
                        ? { socket, rejectUnauthorized: true }
                        : { socket, rejectUnauthorized: true, servername: plainHost };
                const connectedTls = tls.connect(tlsOptions);
                tlsSocket = connectedTls;

                tlsTimer = setTimeout(() => {
                    if (settled) return;
                    fail(
                        new Error(
                            `Upstream TLS handshake timeout after ${TLS_HANDSHAKE_TIMEOUT_MS}ms via proxy (${proxyLabel})`,
                        ),
                    );
                }, TLS_HANDSHAKE_TIMEOUT_MS);
                tlsTimer.unref?.();

                connectedTls.once("secureConnect", () => {
                    if (tlsTimer != null) {
                        clearTimeout(tlsTimer);
                        tlsTimer = undefined;
                    }
                });
                connectedTls.once("error", (error) => {
                    if (signal?.aborted === true) {
                        fail(buildAbortError(signal));
                        return;
                    }
                    fail(
                        new Error(`Upstream TLS failed via proxy: ${sanitizeProxyError(error, proxy)}`, {
                            cause: error,
                        }),
                    );
                });
                return connectedTls;
            };

            innerReq = https.request(
                {
                    hostname: plainHost,
                    port: targetPort,
                    method,
                    path: `${target.pathname}${target.search}`,
                    headers: outHeaders,
                    agent: tunnelAgent,
                },
                (res) => {
                    if (settled) {
                        res.destroy();
                        return;
                    }
                    settled = true;
                    cleanup();
                    const destroyTunnel = () => {
                        tunnelAgent?.destroy();
                    };
                    res.once("close", destroyTunnel);
                    res.once("error", destroyTunnel);
                    resolve(toWebResponse(res, signal));
                },
            );

            innerReq.once("error", (error) => {
                if (signal?.aborted === true) {
                    fail(buildAbortError(signal));
                    return;
                }
                fail(
                    new Error(`Upstream request failed via proxy: ${sanitizeProxyError(error, proxy)}`, {
                        cause: error,
                    }),
                );
            });

            if (bodyBuf != null) innerReq.write(bodyBuf);
            innerReq.end();
        });

        signal?.addEventListener("abort", onAbort, { once: true });
        connectReq.end();
    });
}

/**
 * Returns true when `targetUrl` should be routed through `proxyUrl`.
 * Only non-loopback, non-private HTTP(S) destinations use the proxy.
 */
export function shouldUseProxyForTarget(targetUrl: string, proxyUrl: string): boolean {
    const trimmedProxy = proxyUrl.trim();
    if (trimmedProxy.length === 0) return false;

    const logger = rootLogger.child({ name: "proxy-fetch" });
    let target: URL;
    let proxy: URL;
    try {
        target = new URL(targetUrl);
        proxy = new URL(trimmedProxy);
    } catch (error) {
        logger.debug("Skipping proxy due to unparseable URL", { targetUrl, err: error });
        return false;
    }

    if (!isSupportedProtocol(proxy.protocol) || !isSupportedProtocol(target.protocol)) {
        return false;
    }

    return !isPrivateOrLocalHostname(target.hostname);
}

/**
 * Create a scoped `fetch` implementation that tunnels outbound HTTP(S) requests through
 * `proxyUrl` without mutating `globalThis.fetch`, leaving loopback/private targets direct.
 */
export function createProxyFetch(proxyUrl: string): typeof globalThis.fetch {
    const proxy = new URL(proxyUrl);
    if (!isSupportedProtocol(proxy.protocol)) {
        throw new Error(`Unsupported proxy protocol "${proxy.protocol}". Expected http: or https:.`);
    }

    const logger = rootLogger.child({ name: "proxy-fetch", proxy: proxyDisplay(proxy) });

    return async (input, init) => {
        const targetUrl = resolveInputUrl(input);
        if (!shouldUseProxyForTarget(targetUrl, proxyUrl)) {
            return globalThis.fetch(input, init);
        }

        const reqInfo = await normalizeRequest(input, init);
        const target = new URL(reqInfo.url);

        try {
            if (target.protocol === "http:") {
                return await fetchHttpViaProxy(target, proxy, reqInfo);
            }
            return await fetchHttpsViaProxy(target, proxy, reqInfo);
        } catch (error) {
            logger.error("Proxied LLM request failed", error, {
                extra: { targetHost: target.host, targetProtocol: target.protocol },
            });
            throw error;
        }
    };
}
