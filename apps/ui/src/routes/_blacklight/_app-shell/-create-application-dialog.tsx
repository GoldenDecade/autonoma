import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from "@autonoma/blacklight";
import { useCreateApplication, useUploadPackage } from "lib/query/applications.queries";
import { Monitor, Smartphone } from "lucide-react";
import { useRef, useState } from "react";

type Architecture = "WEB" | "IOS" | "ANDROID";
type ViewportPreset = "desktop" | "mobile";

const ARCHITECTURES: { value: Architecture; label: string }[] = [
  { value: "WEB", label: "Web" },
  { value: "IOS", label: "iOS" },
  { value: "ANDROID", label: "Android" },
];

const VIEWPORT_PRESETS: { value: ViewportPreset; label: string; dimensions: string }[] = [
  { value: "desktop", label: "桌面端", dimensions: "1920x1080" },
  { value: "mobile", label: "移动端 H5", dimensions: "390x844" },
];

const ACCEPTED_PACKAGE_EXTENSIONS = ".apk,.app,.ipa";

interface CreateApplicationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (app: { id: string; slug: string }) => void;
}

function buildCreateApplicationFormData(params: {
  name: string;
  architecture: Architecture;
  url: string;
  viewportPreset: ViewportPreset;
  file: string;
  packageUrl: string;
  photo: string;
}): FormData {
  const formData = new FormData();

  const metadata: Record<string, string> = {
    name: params.name,
    architecture: params.architecture,
  };

  if (params.architecture === "WEB") {
    metadata.url = params.url;
    metadata.viewportPreset = params.viewportPreset;
    if (params.file.length > 0) metadata.file = params.file;
  } else {
    metadata.packageUrl = params.packageUrl;
    metadata.photo = params.photo;
  }

  formData.append("metadata", JSON.stringify(metadata));
  return formData;
}

export function CreateApplicationDialog({ open, onOpenChange, onCreated }: CreateApplicationDialogProps) {
  const [name, setName] = useState("");
  const [architecture, setArchitecture] = useState<Architecture>("WEB");
  const [url, setUrl] = useState("");
  const [viewportPreset, setViewportPreset] = useState<ViewportPreset>("desktop");
  const [file, setFile] = useState("");
  const [packageUrl, setPackageUrl] = useState("");
  const [photo, setPhoto] = useState("");
  const [selectedFileName, setSelectedFileName] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const createApplication = useCreateApplication();
  const uploadPackage = useUploadPackage();

  function resetForm() {
    setName("");
    setArchitecture("WEB");
    setUrl("");
    setViewportPreset("desktop");
    setFile("");
    setPackageUrl("");
    setPhoto("");
    setSelectedFileName("");
    uploadPackage.reset();
    if (fileInputRef.current != null) {
      fileInputRef.current.value = "";
    }
  }

  function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFile = e.target.files?.[0];
    if (selectedFile == null) return;

    setSelectedFileName(selectedFile.name);
    setPackageUrl("");

    uploadPackage.mutate(selectedFile, {
      onSuccess: (data) => {
        setPackageUrl(data.url);
      },
    });
  }

  function handleCreate() {
    const trimmedName = name.trim();
    if (trimmedName.length === 0) return;

    if (architecture === "WEB") {
      if (url.trim().length === 0) return;
    } else {
      if (packageUrl.length === 0 || photo.trim().length === 0) return;
    }

    const formData = buildCreateApplicationFormData({
      name: trimmedName,
      architecture,
      url: url.trim(),
      viewportPreset,
      file: file.trim(),
      packageUrl,
      photo: photo.trim(),
    });

    createApplication.mutate(formData, {
      onSuccess: (created) => {
        onOpenChange(false);
        resetForm();
        onCreated?.({ id: created.id, slug: created.slug });
      },
    });
  }

  const isWeb = architecture === "WEB";
  const isUploading = uploadPackage.isPending;
  const isUploadFailed = uploadPackage.isError;
  const isValid =
    name.trim().length > 0 && (isWeb ? url.trim().length > 0 : packageUrl.length > 0 && photo.trim().length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>新建应用</DialogTitle>
          <DialogDescription>创建一个新应用并开始测试。</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            handleCreate();
          }}
        >
          <DialogBody className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-app-name">名称</Label>
              <Input
                id="create-app-name"
                value={name}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
                placeholder="我的应用"
                autoFocus
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>平台</Label>
              <div className="flex gap-2">
                {ARCHITECTURES.map(({ value, label }) => (
                  <Button
                    key={value}
                    type="button"
                    variant={architecture === value ? "default" : "outline"}
                    size="sm"
                    onClick={() => setArchitecture(value)}
                    aria-label={`create-application-select-platform-${value.toLowerCase()}`}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>

            {isWeb ? (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="create-app-url">URL</Label>
                  <Input
                    id="create-app-url"
                    value={url}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUrl(e.target.value)}
                    placeholder="https://example.com"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>视口预设</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {VIEWPORT_PRESETS.map((preset) => {
                      const isSelected = viewportPreset === preset.value;
                      return (
                        <Button
                          key={preset.value}
                          type="button"
                          variant={isSelected ? "default" : "outline"}
                          size="sm"
                          className="h-auto flex-col items-start gap-0.5 px-3 py-2 text-left"
                          onClick={() => setViewportPreset(preset.value)}
                          aria-pressed={isSelected}
                          aria-label={`create-application-select-viewport-${preset.value}`}
                        >
                          <span className="flex items-center gap-1.5 font-medium">
                            {preset.value === "desktop" ? (
                              <Monitor className="size-3.5 shrink-0" />
                            ) : (
                              <Smartphone className="size-3.5 shrink-0" />
                            )}
                            {preset.label}
                          </span>
                          <span className="font-mono text-3xs opacity-80">{preset.dimensions}</span>
                        </Button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="create-app-file">上传文件（S3 URI，可选）</Label>
                  <Input
                    id="create-app-file"
                    value={file}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFile(e.target.value)}
                    placeholder="s3://bucket/uploads/..."
                  />
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="create-app-package">安装包文件</Label>
                  <input
                    ref={fileInputRef}
                    id="create-app-package"
                    type="file"
                    accept={ACCEPTED_PACKAGE_EXTENSIONS}
                    onChange={handleFileSelected}
                    className="hidden"
                  />
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploading}
                      aria-label="create-application-select-package"
                    >
                      {isUploading ? "上传中..." : "选择文件"}
                    </Button>
                    <span className="text-text-secondary truncate text-sm">
                      {isUploading && selectedFileName}
                      {isUploadFailed && "上传失败，请重试"}
                      {!isUploading && !isUploadFailed && packageUrl.length > 0 && selectedFileName}
                      {!isUploading &&
                        !isUploadFailed &&
                        packageUrl.length === 0 &&
                        selectedFileName.length === 0 &&
                        "未选择文件"}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="create-app-photo">应用图标（S3 URI）</Label>
                  <Input
                    id="create-app-photo"
                    value={photo}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPhoto(e.target.value)}
                    placeholder="s3://bucket/uploads/..."
                  />
                </div>
              </>
            )}
          </DialogBody>
        </form>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" aria-label="create-application-cancel" />}>取消</DialogClose>
          <Button
            onClick={handleCreate}
            disabled={createApplication.isPending || isUploading || !isValid}
            aria-label="create-application-submit"
          >
            {createApplication.isPending ? "创建中..." : "创建"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
