import { useEffect, useRef, useState } from "react";
import {
  beginWebLogin,
  createProject,
  createSharedSession,
  getBuilds,
  isUnauthorized,
  listProjects,
  shouldOfferWebLogin,
  submitJob,
  waitForJob,
} from "./project-api";
import type { GameProject } from "./project-contract";
import {
  readComposerDraft,
  writeComposerDraft,
} from "./composer-draft";
import {
  DEFAULT_EXAMPLES,
  examplesForAll,
  examplesForHomepage,
  type DefaultExampleId,
} from "./default-examples";
import { HOBBYIST_STARTERS } from "./hobbyist-starters";
import {
  extractRulebookText,
  harvestRulebookPageImages,
  prepareImageAsset,
  validateImageAssets,
  validateRulebookFile,
} from "../platform/ingestion";
import { Brand, GameMark } from "./CreatorBrand";
import { ExampleArtwork } from "./ExampleArtwork";
import { generationSourceFields, hobbyistProjectName, href } from "./studio-utils";

export function CreatorHome() {
  const restoredDraft = readComposerDraft();
  const [name, setName] = useState(restoredDraft?.name ?? "我的游戏");
  const [description, setDescription] = useState(restoredDraft?.description ?? "");
  const [rulebook, setRulebook] = useState<File>();
  const [visualAssets, setVisualAssets] = useState<File[]>([]);
  const [visualAssetUse, setVisualAssetUse] = useState<"visual-reference" | "project-asset">(
    "visual-reference",
  );
  const [projects, setProjects] = useState<GameProject[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stageLabel, setStageLabel] = useState("");
  const [completedStages, setCompletedStages] = useState(0);
  const [exampleBusy, setExampleBusy] = useState<DefaultExampleId | null>(null);
  const resumeAfterLogin = useRef(restoredDraft?.resume ?? null);
  const resumeExampleId = useRef(restoredDraft?.exampleId);
  const submittingRef = useRef(false);
  // G3D-17: homepage stays 汐屿-only; `?examples=all`（「更多示例」）lists every sample on the same page.
  const showAllExamples =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("examples") === "all";
  const visibleExamples = showAllExamples ? examplesForAll() : examplesForHomepage();

  useEffect(() => {
    listProjects().then(setProjects).catch((reason: Error) => {
      if (isUnauthorized(reason)) return;
      if (/<!doctype|unexpected token/i.test(reason.message)) return;
      setError(reason.message);
    });
  }, []);

  useEffect(() => {
    writeComposerDraft({
      name,
      description,
      resume: resumeAfterLogin.current,
      exampleId: resumeExampleId.current,
    });
  }, [name, description]);

  useEffect(() => {
    const resume = resumeAfterLogin.current;
    const exampleId = resumeExampleId.current;
    if (!shouldOfferWebLogin() || !resume) return;
    resumeAfterLogin.current = null;
    resumeExampleId.current = undefined;
    writeComposerDraft({
      name: restoredDraft?.name ?? "我的游戏",
      description,
      resume: null,
    });
    if (resume === "generate") {
      void submit({ preventDefault() {} } as React.FormEvent);
      return;
    }
    if (resume === "example" && exampleId) {
      void copyExample(exampleId);
    }
  }, []);

  async function createAndOpenSession(buildId: string, exampleId?: DefaultExampleId) {
    setStageLabel("创建共享会话");
    const session = await createSharedSession(buildId, {
      seed: 42,
      idempotencyKey: crypto.randomUUID(),
      // G3D-16 / G3D-04b: Tidewell homepage open includes a Room AI seat so 2 clicks reach a playable room.
      ...(exampleId === "tidewell-isles" ? { aiSeats: [1] as number[] } : {}),
    });
    window.location.assign(session.sessionUrl);
  }

  async function runPipeline(
    sourceContent: string,
    sourceName: string,
    sourceKind: "rulebook" | "brief",
    visualInputs: Array<{
      name: string;
      content: string;
      pageNumber: number;
      imageUse: "visual-reference" | "project-asset";
    }> = [],
  ) {
    setCompletedStages(1);
    setStageLabel("正在创建这局游戏");
    const starter = HOBBYIST_STARTERS.find((item) => item.text === description);
    const projectName = hobbyistProjectName(
      name === "我的游戏" && starter ? starter.label : name,
      description,
    );
    const created = await createProject(projectName);
    setStageLabel("正在把想法变成可玩版本");
    const generationSourceName = sourceContent.trim()
      ? sourceName
      : `${projectName} visual material`;
    const idea = description.trim() || (visualAssets.length
      ? `根据上传的 ${visualAssets.length} 份视觉素材，创建一个可玩的规则游戏。`
      : sourceContent);
    const queuedGeneration = await submitJob(created.project.id, {
      kind: "generate-rule-system",
      expectedVersion: created.project.version,
      idea,
      name: projectName,
      ...generationSourceFields(
        sourceContent,
        generationSourceName,
        sourceKind,
        visualInputs.length > 0,
      ),
      visualInputs,
      idempotencyKey: crypto.randomUUID(),
    });
    const generated = await waitForJob(queuedGeneration.id);
    if (generated.status === "failed") {
      throw new Error(generated.error ?? "规则生成失败。");
    }
    setCompletedStages(2);
    setStageLabel("打开这局游戏");
    setProjects(await listProjects());
    window.location.assign(created.studioUrl);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    setError("");
    try {
      const sourceContent = rulebook
        ? await extractRulebookText(rulebook)
        : "";
      if (!sourceContent && !description.trim() && !visualAssets.length) {
        throw new Error("请描述你的游戏想法，提供规则来源，或添加图片素材。");
      }
      const rulebookImages = rulebook
        ? (await harvestRulebookPageImages(rulebook).catch(() => [])).map((image) => ({
            ...image,
            imageUse: "project-asset" as const,
          }))
        : [];
      const uploadedImages = await Promise.all(
        visualAssets.map((file, index) => prepareImageAsset(file, index + 1)),
      ).then((images) => images.map((image) => ({ ...image, imageUse: visualAssetUse })));
      if (uploadedImages.length + rulebookImages.length > 8) {
        throw new Error("本次生成最多保留 8 张图片素材，请减少图片或规则书页面素材。");
      }
      await runPipeline(
        sourceContent,
        rulebook?.name || `${name.trim()} idea.txt`,
        rulebook ? "rulebook" : "brief",
        [...uploadedImages, ...rulebookImages],
      );
    } catch (reason) {
      if (isUnauthorized(reason) && shouldOfferWebLogin()) {
        writeComposerDraft({
          name,
          description,
          resume: "generate",
        });
        beginWebLogin("/");
        return;
      }
      setError(reason instanceof Error ? reason.message : "生成项目失败。");
      setCompletedStages(0);
    } finally {
      submittingRef.current = false;
      setBusy(false);
      setStageLabel("");
    }
  }

  async function copyExample(exampleId: DefaultExampleId) {
    const example = DEFAULT_EXAMPLES.find((item) => item.id === exampleId);
    if (!example) return;
    setExampleBusy(exampleId);
    setError("");
    setBusy(true);
    setCompletedStages(1);
    try {
      setStageLabel("正在开局");
      const created = await createProject(example.title, exampleId);
      setCompletedStages(2);
      setStageLabel("正在生成可玩版本");
      const queuedBuild = await submitJob(created.project.id, {
        kind: "compile-build",
        expectedVersion: created.project.version,
        idempotencyKey: crypto.randomUUID(),
      });
      const built = await waitForJob(queuedBuild.id);
      if (built.status === "failed") throw new Error(built.error ?? "编译失败。");
      setCompletedStages(4);
      const builds = await getBuilds(created.project.id);
      const build = builds[0];
      if (!build) throw new Error("编译成功但未找到 Build。");
      setCompletedStages(5);
      setProjects(await listProjects());
      await createAndOpenSession(build.id, exampleId);
    } catch (reason) {
      if (isUnauthorized(reason) && shouldOfferWebLogin()) {
        writeComposerDraft({
          name,
          description,
          resume: "example",
          exampleId,
        });
        beginWebLogin("/");
        return;
      }
      setError(reason instanceof Error ? reason.message : "复制案例失败。");
      setCompletedStages(0);
    } finally {
      setExampleBusy(null);
      setBusy(false);
      setStageLabel("");
    }
  }

  function selectRulebook(file?: File) {
    if (!file) return;
    const validationError = validateRulebookFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setRulebook(file);
    setError("");
    if (name === "我的游戏") {
      setName(file.name.replace(/\.(pdf|txt|md|markdown)$/i, ""));
    }
  }

  function selectVisualAssets(files?: FileList | File[]) {
    const next = Array.from(files ?? []);
    if (!next.length) return;
    const validationErrors = validateImageAssets(next);
    if (validationErrors.length) {
      setError(validationErrors.join(" "));
      return;
    }
    setVisualAssets(next);
    setError("");
  }

  const showPipeline = busy || completedStages > 0;
  const hasGenerationInput = Boolean(
    description.trim() || rulebook || visualAssets.length,
  );
  const selectedStarterId = HOBBYIST_STARTERS.find((starter) => starter.text === description)?.id;

  return (
    <main className="studio-home" id="main">
      <header className="shell-header">
        <Brand />
        <nav aria-label="主导航">
          <a aria-current="page" href={href("/")}>创作台</a>
          <a href={href("/games")}>我的游戏</a>
          <a href={href("/settings")}>设置</a>
          <a className="nav-install" href="/chatgpt-plugin">在 Codex 中使用</a>
        </nav>
      </header>

      <section className="studio-stage">
        <div className="studio-welcome">
          <div className="studio-mark" aria-hidden="true"><GameMark /></div>
          <h1><span>把想法变成游戏，</span><span>邀请朋友一起玩。</span></h1>
          <span>
            <span>写下想法，或上传剧本和规则。</span>
            <span>生成可玩的一局，用链接邀请朋友。</span>
          </span>
        </div>

        <form
          aria-busy={busy}
          autoComplete="off"
          className="studio-composer"
          onSubmit={submit}
        >
            <label className="studio-idea-field">
              <span className="sr-only">描述你的游戏想法</span>
              <textarea
                maxLength={12_000}
                onChange={(event) => setDescription(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder="描述游戏想法，或粘贴规则。例如：三人剧本杀，每人有一条私密线索。"
                rows={3}
                value={description}
              />
            </label>

            <div className="studio-starter-row" aria-label="常用开局">
              {HOBBYIST_STARTERS.map((starter) => (
                <button
                  aria-pressed={selectedStarterId === starter.id}
                  className={selectedStarterId === starter.id ? "is-selected" : undefined}
                  disabled={busy}
                  key={starter.id}
                  onClick={() => setDescription(starter.text)}
                  type="button"
                >
                  {starter.label}
                </button>
              ))}
            </div>

            <div className="studio-attach-row">
              <label
                className={`studio-dropzone ${rulebook ? "has-file" : ""}`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  selectRulebook(event.dataTransfer.files[0]);
                }}
              >
                <input
                  accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown"
                  aria-label="附上剧本或规则"
                  onChange={(event) => selectRulebook(event.currentTarget.files?.[0])}
                  type="file"
                />
                <span className="studio-file-icon" aria-hidden="true">↥</span>
                <span>
                  <strong>{rulebook ? rulebook.name : "附上剧本或规则"}</strong>
                  <small>{rulebook ? `${(rulebook.size / 1024).toFixed(1)} KB · 点击替换` : "PDF / TXT / MD · 可选"}</small>
                </span>
              </label>

              <label
                className={`studio-dropzone ${visualAssets.length ? "has-file" : ""}`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  selectVisualAssets(event.dataTransfer.files);
                }}
              >
                <input
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  aria-label="添加图片"
                  aria-describedby="asset-upload-help"
                  multiple
                  onChange={(event) => selectVisualAssets(event.currentTarget.files ?? undefined)}
                  type="file"
                />
                <span className="studio-file-icon" aria-hidden="true">▧</span>
                <span>
                  <strong>{visualAssets.length ? `${visualAssets.length} 张图片` : "添加图片"}</strong>
                  <small id="asset-upload-help">卡牌、地图或参考图 · 可选</small>
                </span>
              </label>
            </div>

            {visualAssets.length > 0 && (
              <div className="studio-fields image-use-field">
                <label>
                  <span>这些图片怎么用</span>
                  <select
                    onChange={(event) => setVisualAssetUse(
                      event.currentTarget.value as "visual-reference" | "project-asset",
                    )}
                    value={visualAssetUse}
                  >
                    <option value="visual-reference">只参考风格，不直接放进游戏</option>
                    <option value="project-asset">原样放进卡牌或桌面</option>
                  </select>
                </label>
              </div>
            )}

            <footer className="studio-submit-row">
              <span id="studio-submit-help">写想法、粘贴规则或附上文件。按 Ctrl/⌘ + Enter 也可提交。</span>
              <button
                aria-describedby="studio-submit-help"
                disabled={busy || !hasGenerationInput}
                type="submit"
              >
                {busy ? <><i className="studio-spinner" /> 生成中…</> : <>生成可玩版本</>}
              </button>
            </footer>
        </form>

        {showPipeline && (
          <p className="studio-progress" role="status">
            {stageLabel || "正在把想法变成可玩版本…"}
          </p>
        )}

        {error && <p className="studio-error" role="alert">生成失败：{error} 修改输入后可用同一个按钮重试。</p>}

        {!showPipeline && (
          <section aria-labelledby="examples-heading" className="studio-examples">
            <header className="gallery-heading">
              <h2 id="examples-heading">先玩一局现成的</h2>
              <p>挑一款，开局后就能邀请朋友。</p>
            </header>
            <div
              className="example-grid example-grid-showcase"
              data-homepage-showcase={showAllExamples ? "all" : "tidewell"}
            >
              {visibleExamples.map((example) => (
                <article key={example.id}>
                  <ExampleArtwork exampleId={example.id} />
                  <div className="example-body">
                    <p className="example-kicker">{example.kicker}</p>
                    <h3>{example.title}</h3>
                    <p>{example.summary}</p>
                    <dl>
                      <div><dt>人数</dt><dd>{example.players}</dd></div>
                      <div><dt>时长</dt><dd>{example.duration}</dd></div>
                    </dl>
                    <button
                      disabled={Boolean(exampleBusy) || busy}
                      onClick={() => copyExample(example.id)}
                      type="button"
                    >
                      {exampleBusy === example.id ? "正在开局…" : "先玩这一局"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
            <p className="example-more">
              {showAllExamples ? (
                <a href={href("/")}>只看汐屿</a>
              ) : (
                <a data-testid="more-examples" href={`${href("/")}?examples=all`}>更多示例（港口十三号 · 雾岭山庄 · 灵感接力）</a>
              )}
            </p>
          </section>
        )}
        {projects.length > 0 && !showPipeline && (
          <section aria-labelledby="recent-heading" className="studio-recent">
            <header className="gallery-heading">
              <h2 id="recent-heading">继续创作</h2>
              <a href={href("/games")}>查看全部游戏</a>
            </header>
            <nav aria-label="最近项目">
              {projects.slice(0, 4).map((project) => (
                <a href={href(`/studio/${project.id}`)} key={project.id}>
                  <strong>{project.name}</strong><span>打开游戏</span>
                </a>
              ))}
            </nav>
          </section>
        )}
      </section>
    </main>
  );
}
