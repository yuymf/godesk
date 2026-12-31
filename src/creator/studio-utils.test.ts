import { describe, expect, it } from "vitest";
import {
  buildCanOpenSharedSession,
  draftExpectedVersion,
  generationSourceFields,
  hobbyistProjectName,
  latestBuildPlaytestComparison,
  latestStudioPlayTarget,
  latestActiveCreatorJob,
  parseRuleSystemStructure,
  participantFeedbackInbox,
  projectActivityRequiresFullRefresh,
  shouldStartRuleSystemDraft,
  studioHobbyistFocus,
  upsertCreatorJob,
  visibleCreatorJob,
} from "./studio-utils";
import { displayActionDescription, roomActionTitle, roomSurfaceCopy } from "./room-presentation";
import type { CreatorJob, PlayableBuild, PlaytestRun, SharedSession } from "./project-contract";
import { logicalPathname } from "../public-mount";
import { DEFAULT_EXAMPLES } from "./default-examples";
import {
  isUnauthorized,
  ProjectApiError,
  publicSharedSession,
  sharedSessionSocketUrl,
} from "./project-api";

describe("studio-utils", () => {
  const queuedJob = {
    id: "job_demo",
    projectId: "project_demo",
    kind: "compile-build" as const,
    status: "queued" as const,
    idempotencyKey: "key_demo",
    createdAt: "2026-08-11T00:00:00.000Z",
    updatedAt: "2026-08-11T00:00:00.000Z",
  };

  it("replaces a polled job snapshot instead of duplicating it", () => {
    const runningJob = {
      ...queuedJob,
      status: "running" as const,
      updatedAt: "2026-08-11T00:00:01.000Z",
    };

    expect(upsertCreatorJob([queuedJob], runningJob)).toEqual([runningJob]);
  });

  it("shows the newest durable task that is still active", () => {
    const runningJob = {
      ...queuedJob,
      status: "running" as const,
      updatedAt: "2026-08-11T00:00:01.000Z",
    };
    const completedJob = {
      ...queuedJob,
      id: "job_newer_but_done",
      status: "succeeded" as const,
      updatedAt: "2026-08-11T00:00:02.000Z",
    };

    expect(latestActiveCreatorJob([completedJob, runningJob])).toEqual(runningJob);
    expect(visibleCreatorJob([completedJob, runningJob])).toEqual(runningJob);
  });

  it("keeps the latest durable result visible when no task is active", () => {
    const completedJob = {
      ...queuedJob,
      status: "succeeded" as const,
      updatedAt: "2026-08-11T00:00:02.000Z",
    };

    expect(visibleCreatorJob([completedJob])).toEqual(completedJob);
  });

  it("does a full Studio refresh only when project or job activity changes", () => {
    expect(projectActivityRequiresFullRefresh(3, 3, [queuedJob], [queuedJob])).toBe(false);
    expect(projectActivityRequiresFullRefresh(3, 3, [queuedJob], [{
      ...queuedJob,
      result: { warnings: ["same activity, richer payload"] },
    } as CreatorJob])).toBe(false);
    expect(projectActivityRequiresFullRefresh(3, 4, [queuedJob], [queuedJob])).toBe(true);
    expect(projectActivityRequiresFullRefresh(3, 3, [queuedJob], [{
      ...queuedJob,
      status: "running",
      updatedAt: "2026-08-11T00:00:01.000Z",
    }])).toBe(true);
  });

  it("compares only the newest two builds with matching playtest seeds", () => {
    const build = (id: string, createdAt: string) => ({ id, createdAt }) as PlayableBuild;
    const playtest = (
      id: string,
      buildId: string,
      seed: number,
      createdAt: string,
    ) => ({ id, buildId, seed, createdAt }) as PlaytestRun;
    const oldBuild = build("build_old", "2026-08-11T00:00:00.000Z");
    const baselineBuild = build("build_baseline", "2026-08-11T00:00:01.000Z");
    const candidateBuild = build("build_candidate", "2026-08-11T00:00:02.000Z");
    const baselinePlaytest = playtest("playtest_baseline", baselineBuild.id, 42, "2026-08-11T00:00:03.000Z");
    const candidatePlaytest = playtest("playtest_candidate", candidateBuild.id, 42, "2026-08-11T00:00:04.000Z");

    expect(latestBuildPlaytestComparison(
      [candidateBuild, oldBuild, baselineBuild],
      [playtest("playtest_old", oldBuild.id, 42, "2026-08-11T00:00:05.000Z"), candidatePlaytest, baselinePlaytest],
    )).toEqual({
      baselineBuild,
      baselinePlaytest,
      candidateBuild,
      candidatePlaytest,
    });
  });

  it("does not compare two builds without the same seed", () => {
    const baselineBuild = { id: "build_baseline", createdAt: "2026-08-11T00:00:00.000Z" } as PlayableBuild;
    const candidateBuild = { id: "build_candidate", createdAt: "2026-08-11T00:00:01.000Z" } as PlayableBuild;

    expect(latestBuildPlaytestComparison(
      [baselineBuild, candidateBuild],
      [
        { buildId: baselineBuild.id, seed: 1, createdAt: "2026-08-11T00:00:02.000Z" } as PlaytestRun,
        { buildId: candidateBuild.id, seed: 42, createdAt: "2026-08-11T00:00:03.000Z" } as PlaytestRun,
      ],
    )).toBeUndefined();
  });

  it("targets the newest Build and only its newest Shared Session for Studio play", () => {
    const olderBuild = {
      id: "build_old",
      createdAt: "2026-08-11T00:00:00.000Z",
    } as PlayableBuild;
    const latestBuild = {
      id: "build_latest",
      createdAt: "2026-08-11T00:00:02.000Z",
    } as PlayableBuild;
    const oldBuildSession = {
      id: "room_wrong_build",
      buildId: olderBuild.id,
      createdAt: "2026-08-11T00:00:04.000Z",
    } as SharedSession;
    const olderLatestBuildSession = {
      id: "room_older",
      buildId: latestBuild.id,
      createdAt: "2026-08-11T00:00:01.000Z",
    } as SharedSession;
    const newestLatestBuildSession = {
      id: "room_newest",
      buildId: latestBuild.id,
      createdAt: "2026-08-11T00:00:03.000Z",
    } as SharedSession;

    expect(latestStudioPlayTarget(
      [olderBuild, latestBuild],
      [oldBuildSession, newestLatestBuildSession, olderLatestBuildSession],
    )).toEqual({ build: latestBuild, session: newestLatestBuildSession });
  });

  it("opens a Shared Session only for executable Builds that pass both floors", () => {
    const build = {
      ruleSystem: { runtimeSupport: { status: "executable", kernel: {
        type: "score-race-v1", victoryTarget: 8, maxTurns: 12,
        actions: [{ id: "score", label: "Score", points: 1 }],
      } } },
      presentationFloor: { status: "passed" },
      playabilityFloor: { status: "passed" },
    } as PlayableBuild;
    expect(buildCanOpenSharedSession(build)).toBe(true);
    expect(buildCanOpenSharedSession({
      ...build,
      ruleSystem: { runtimeSupport: { status: "executable" } },
    } as PlayableBuild)).toBe(false);
    expect(buildCanOpenSharedSession({
      ...build,
      presentationFloor: { status: "failed" },
    } as PlayableBuild)).toBe(false);
    expect(buildCanOpenSharedSession({
      ...build,
      playabilityFloor: { status: "failed" },
    } as PlayableBuild)).toBe(false);
    expect(buildCanOpenSharedSession({
      ...build,
      ruleSystem: { runtimeSupport: { status: "draft" } },
    } as PlayableBuild)).toBe(false);
  });

  it("keeps the version where editing began after polling sees a newer project", () => {
    expect(draftExpectedVersion(3, 4)).toBe(3);
  });

  it("uses the visible version when no Rule System draft exists", () => {
    expect(draftExpectedVersion(null, 4)).toBe(4);
  });

  it("keeps the installation surface on a trailing-slash URL", () => {
    expect(logicalPathname("/chatgpt-plugin/")).toBe("/chatgpt-plugin");
    expect(logicalPathname("////")).toBe("/");
  });

  it("builds Room WebSocket and share URLs from a signed share token", () => {
    expect(sharedSessionSocketUrl("room/a b", "share/token", {
      origin: "https://godesk.example",
      protocol: "https:",
    })).toBe(
      "wss://godesk.example/api/sessions/room%2Fa%20b/events?share=share%2Ftoken",
    );
    expect(publicSharedSession({
      id: "room/a b",
      projectId: "project_demo",
      buildId: "build_demo",
      seed: 42,
      state: {
        turn: 0,
        activeSeat: 0,
        scores: [0],
        status: "active",
        winnerSeat: null,
      },
      seats: [],
      acceptedActions: [],
      feedback: [],
      experiment: null,
      replayId: "replay/a b",
      createdAt: "2026-08-11T00:00:00.000Z",
    }, "https://godesk.example", "share/token")).toMatchObject({
      sessionUrl:
        "https://godesk.example/room/room%2Fa%20b?share=share%2Ftoken",
      replayUrl:
        "https://godesk.example/replay/replay%2Fa%20b?share=share%2Ftoken",
    });
  });

  it("orders participant feedback by its latest persisted update", () => {
    const session = (id: string, feedbackId: string, updatedAt: string) => ({
      id,
      feedback: [{
        id: feedbackId,
        seat: 0,
        rating: 4,
        comment: `${feedbackId} comment`,
        moment: { actionSequence: 1, actionId: "act" },
        createdAt: updatedAt,
        updatedAt,
      }],
    }) as SharedSession;
    const older = session("room_old", "feedback_old", "2026-08-11T00:00:01.000Z");
    const newer = session("room_new", "feedback_new", "2026-08-11T00:00:02.000Z");

    expect(participantFeedbackInbox([older, newer]).map(({ feedback }) => feedback.id))
      .toEqual(["feedback_new", "feedback_old"]);
  });

  it("starts the optimistic baseline when Source Library editing begins", () => {
    expect(shouldStartRuleSystemDraft("", "first source note")).toBe(true);
    expect(shouldStartRuleSystemDraft("first source note", "edited note")).toBe(false);
    expect(shouldStartRuleSystemDraft("", "   ")).toBe(false);
  });

  it("omits an empty optional source from idea-only generation", () => {
    expect(generationSourceFields("", "idea.txt", "brief")).toEqual({});
    expect(generationSourceFields("", "idea visual material", "brief", true)).toEqual({
      sourceName: "idea visual material",
      sourceKind: "brief",
    });
    expect(generationSourceFields("rules", "rules.txt", "brief")).toEqual({
      sourceContent: "rules",
      sourceName: "rules.txt",
      sourceKind: "brief",
    });
  });

  it("keeps the room action labels switchable without mixing languages", () => {
    expect(roomActionTitle("zh", 0)).toBe("行动 1");
    expect(roomActionTitle("en", 0)).toBe("Action 1");
  });

  it("offers a non-tabletop conversation game on the creator home", () => {
    expect(DEFAULT_EXAMPLES).toContainEqual(expect.objectContaining({
      id: "idea-relay",
      title: "灵感接力",
    }));
  });

  it("registers tidewell-isles as a default example template (G3D-16)", () => {
    expect(DEFAULT_EXAMPLES).toContainEqual(expect.objectContaining({
      id: "tidewell-isles",
      title: "汐屿",
    }));
  });

  it("renders conversation games without tabletop presentation labels", () => {
    expect(roomSurfaceCopy("conversation", "zh")).toEqual({
      label: "对话接力",
      title: "发言记录",
      visual: "这一局的接力记录",
    });
    expect(roomSurfaceCopy("table", "zh").label).toBe("桌面游戏");
    expect(roomSurfaceCopy("scene", "zh").label).toBe("场景游戏");
  });

  it("does not leak Rule System glossary into room copy", () => {
    expect(JSON.stringify([
      roomSurfaceCopy("table", "en"),
      roomSurfaceCopy("cards", "en"),
      roomSurfaceCopy("screen", "en"),
      roomSurfaceCopy("scene", "en"),
      roomSurfaceCopy("hybrid", "en"),
      displayActionDescription("Score points", "zh"),
    ])).not.toMatch(/Rule System/);
    expect(displayActionDescription("Score points", "zh")).toBe("按当前规则执行此行动。");
  });

  it("rejects incomplete rule structure drafts before saving", () => {
    expect(() => parseRuleSystemStructure('{"rules":[]}')).toThrow(
      "规则结构 JSON 缺少必填字段。",
    );
  });

  it("names a hobbyist project from the idea when the default title is left alone", () => {
    expect(hobbyistProjectName("我的游戏", "三个人在别墅里互相怀疑谁是凶手")).toBe(
      "三个人在别墅里互相怀疑谁是凶手".slice(0, 16),
    );
    expect(hobbyistProjectName("雾岭山庄", "随便写点想法")).toBe("雾岭山庄");
  });

  it("treats only HTTP 401 as a login handoff", () => {
    expect(isUnauthorized(new ProjectApiError("需要登录后才能继续。", 401, {}))).toBe(true);
    expect(isUnauthorized(new ProjectApiError("GoDesk 服务暂时不可用。", 503, {}))).toBe(false);
    expect(isUnauthorized(new Error("network"))).toBe(false);
  });

  it("puts play first once a joinable game exists", () => {
    expect(studioHobbyistFocus("pending", false)).toBe("plan");
    expect(studioHobbyistFocus("approved", true)).toBe("play");
    expect(studioHobbyistFocus("approved", false)).toBe("setup");
  });
});
