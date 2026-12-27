import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from "@autonoma/blacklight";
import { UploadSimpleIcon } from "@phosphor-icons/react/UploadSimple";
import { XIcon } from "@phosphor-icons/react/X";
import * as Sentry from "@sentry/react";
import { parseTestMarkdown } from "lib/parse-test-markdown";
import { useFolders } from "lib/query/folders.queries";
import { useScenariosForApp } from "lib/query/scenarios.queries";
import { useAddTestToEdit, useAddTestsToEdit } from "lib/query/snapshot-edit.queries";
import { toastManager } from "lib/toast-manager";
import { Suspense, useRef, useState } from "react";
import { useCurrentApplication } from "../../../-use-current-application";

interface AddTestDialogProps {
  snapshotId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddTestDialog({ snapshotId, open, onOpenChange }: AddTestDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>添加用例</DialogTitle>
          <DialogDescription>向当前编辑中的快照添加新用例。</DialogDescription>
        </DialogHeader>
        <Suspense fallback={<Skeleton className="mx-6 mb-6 h-64 w-auto" />}>
          <AddTestFormContent snapshotId={snapshotId} onClose={() => onOpenChange(false)} />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}

// ─── Form ────────────────────────────────────────────────────────────────────

const NO_SCENARIO_VALUE = "__none__";
const MIN_DESCRIPTION_LENGTH = 20;
type AddTab = "text" | "upload";

function AddTestFormContent({ snapshotId, onClose }: { snapshotId: string; onClose: () => void }) {
  const currentApp = useCurrentApplication();
  const { data: scenarios } = useScenariosForApp(currentApp.id);
  const { data: folders } = useFolders();

  const [activeTab, setActiveTab] = useState<AddTab>("text");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [text, setText] = useState("");
  const [scenarioId, setScenarioId] = useState("");
  const [folderId, setFolderId] = useState(folders[0]?.id ?? "");
  const [files, setFiles] = useState<File[]>([]);

  const addTest = useAddTestToEdit();
  const addTests = useAddTestsToEdit();
  const isSubmitting = addTest.isPending || addTests.isPending;

  function resetForm() {
    setName("");
    setDescription("");
    setText("");
    setFiles([]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const selectedScenarioId = scenarioId !== "" ? scenarioId : undefined;

    if (activeTab === "text") {
      addTest.mutate(
        { snapshotId, name, description, plan: text, folderId, scenarioId: selectedScenarioId },
        {
          onSuccess: () => {
            resetForm();
            onClose();
          },
        },
      );
    } else {
      let tests: Array<{ name: string; description: string; plan: string; folderId: string }>;
      try {
        tests = await Promise.all(
          files.map(async (file) => {
            const { description, plan } = parseTestMarkdown(await file.text());
            return { name: file.name.replace(/\.(md|markdown)$/i, ""), description, plan, folderId };
          }),
        );
      } catch (error) {
        Sentry.captureException(error);
        toastManager.add({
          title: "无法读取上传的用例文件",
          description: `每个文件必须以 YAML frontmatter 开头，且包含至少 ${MIN_DESCRIPTION_LENGTH} 个字符的 description 描述。`,
          type: "critical",
        });
        return;
      }
      addTests.mutate(
        { snapshotId, tests, scenarioId: selectedScenarioId },
        {
          onSuccess: () => {
            resetForm();
            onClose();
          },
        },
      );
    }
  }

  const hasFolderId = folderId !== "";
  const isDescriptionValid = description.trim().length >= MIN_DESCRIPTION_LENGTH;
  const isTextValid = name.trim() !== "" && isDescriptionValid && text.trim() !== "" && hasFolderId;
  const isUploadValid = files.length > 0 && hasFolderId;
  const isValid = activeTab === "text" ? isTextValid : isUploadValid;

  return (
    <form onSubmit={(e) => void handleSubmit(e)}>
      <DialogBody className="flex flex-col gap-4">
        {folders.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <Label>文件夹</Label>
            <Select<string> value={folderId} onValueChange={(value) => setFolderId(value ?? "")}>
              <SelectTrigger className="w-full">
                <SelectValue>{folders.find((f) => f.id === folderId)?.name}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {folders.map((folder) => (
                  <SelectItem key={folder.id} value={folder.id}>
                    {folder.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {scenarios != null && scenarios.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <Label>测试场景</Label>
            <Select<string>
              value={scenarioId === "" ? NO_SCENARIO_VALUE : scenarioId}
              onValueChange={(value) => {
                setScenarioId(value === NO_SCENARIO_VALUE || value == null ? "" : value);
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_SCENARIO_VALUE}>无</SelectItem>
                {scenarios.map((scenario) => (
                  <SelectItem key={scenario.id} value={scenario.id}>
                    {scenario.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <Tabs value={activeTab} onValueChange={(v: string) => setActiveTab(v as AddTab)}>
          <TabsList>
            <TabsTrigger value="text">文本输入</TabsTrigger>
            <TabsTrigger value="upload">上传文件</TabsTrigger>
          </TabsList>

          <TabsContent value="text" className="mt-3 flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="add-test-name">
                名称 <span className="text-status-critical">*</span>
              </Label>
              <Input
                id="add-test-name"
                placeholder="输入用例名称"
                value={name}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="add-test-description">
                描述 <span className="text-status-critical">*</span>
              </Label>
              <Textarea
                id="add-test-description"
                placeholder="说明该用例验证什么：用户操作、预期结果及其重要性..."
                value={description}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value)}
                className="min-h-20 resize-none"
              />
              <p className="text-2xs text-text-secondary">
                请描述该用例验证的预期行为（具体、可证伪的结论，而非具体操作步骤）。创建后不可修改（至少 {MIN_DESCRIPTION_LENGTH} 个字符）。
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="add-test-plan">
                测试计划 <span className="text-status-critical">*</span>
              </Label>
              <Textarea
                id="add-test-plan"
                placeholder="使用 Markdown 编写测试计划..."
                value={text}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setText(e.target.value)}
                className="min-h-32 resize-none"
              />
            </div>
          </TabsContent>

          <TabsContent value="upload" className="mt-3 flex flex-col gap-2">
            <MarkdownFileInput files={files} onChange={setFiles} />
            <p className="text-2xs text-text-secondary">
              每个文件必须以 YAML frontmatter 开头，并包含至少 {MIN_DESCRIPTION_LENGTH} 个字符的 <code>description</code> 字段说明验证目标。
            </p>
          </TabsContent>
        </Tabs>
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" disabled={!isValid || isSubmitting} size="sm">
          {isSubmitting
            ? "添加中..."
            : activeTab === "upload" && files.length > 1
              ? `添加 ${files.length} 个用例`
              : "添加用例"}
        </Button>
      </DialogFooter>
    </form>
  );
}

// ─── Markdown File Input ─────────────────────────────────────────────────────

function MarkdownFileInput({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    if (selected.length === 0) return;
    const existingNames = new Set(files.map((f) => f.name));
    onChange([...files, ...selected.filter((f) => !existingNames.has(f.name))]);
    e.target.value = "";
  }

  function remove(index: number) {
    onChange(files.filter((_, i) => i !== index));
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".md,.markdown,text/markdown"
        className="sr-only"
        onChange={handleChange}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="flex h-9 w-full items-center gap-2 border border-dashed border-border-mid bg-transparent px-3 font-mono text-2xs text-text-secondary transition-colors hover:border-border-highlight hover:text-text-primary"
      >
        <UploadSimpleIcon size={14} className="shrink-0" />
        {files.length === 0 ? "上传 Markdown 文件" : "继续添加文件"}
      </button>
      {files.length > 0 && (
        <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
          {files.map((file, i) => (
            <li
              key={file.name}
              className="flex items-center gap-2 border border-border-dim bg-surface-base px-3 py-1.5 font-mono text-2xs text-text-secondary"
            >
              <span className="flex-1 truncate">{file.name}</span>
              <button
                type="button"
                onClick={() => remove(i)}
                aria-label={`移除 ${file.name}`}
                className="shrink-0 text-text-secondary transition-colors hover:text-text-primary"
              >
                <XIcon size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
