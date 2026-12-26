import type { KeyboardDriver, TypeOptions } from "@autonoma/engine";
import type { ActivePageManager } from "../active-page-manager";
import { runPlaywright } from "./playwright-error";

function containsNonAscii(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) > 0x7f) return true;
    }
    return false;
}

export class PlaywrightKeyboardDriver implements KeyboardDriver {
    constructor(private readonly pageManager: ActivePageManager) {}

    async selectAll(): Promise<void> {
        await runPlaywright(() => this.pageManager.current.keyboard.press("ControlOrMeta+A"));
    }

    async clear(): Promise<void> {
        await runPlaywright(async () => {
            await this.selectAll();
            await this.pageManager.current.keyboard.press("Backspace");
        });
    }

    async type(text: string, options?: TypeOptions): Promise<void> {
        if (options?.overwrite === true) {
            await this.selectAll();
            await runPlaywright(() => this.pageManager.current.keyboard.press("Backspace"));
        }

        // insertText avoids IME/keystroke drops for non-ASCII input (such as Chinese) in React/Taro forms.
        if (containsNonAscii(text)) {
            await runPlaywright(() => this.pageManager.current.keyboard.insertText(text));
            return;
        }

        await runPlaywright(() => this.pageManager.current.keyboard.type(text));
    }

    async press(key: string): Promise<void> {
        await runPlaywright(() => this.pageManager.current.keyboard.press(key));
    }
}
