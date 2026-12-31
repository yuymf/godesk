import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SharedSession } from "./project-contract";
import { StudioValidationPanel } from "./StudioValidationPanel";

function sessionWithFeedback(): SharedSession {
  return {
    id: "room_demo",
    buildId: "build_demo",
    replayUrl: "/replay/replay_demo",
    experiment: {
      hypothesisId: "hyp_1",
      question: "第二回合有没有张力？",
      successSignal: "两位玩家都做出不同选择",
    },
    feedback: [{
      id: "feedback_1",
      seat: 0,
      rating: 4,
      comment: "目标清楚，第二回合还可以更有张力。",
      moment: { actionSequence: 1, actionId: "speak" },
      createdAt: "2026-08-11T00:00:00.000Z",
      updatedAt: "2026-08-11T00:00:00.000Z",
    }],
  } as SharedSession;
}

describe("StudioValidationPanel", () => {
  it("keeps a folded friends inbox and omits hypothesis/finding CRUD", () => {
    const html = renderToStaticMarkup(
      createElement(StudioValidationPanel, {
        builds: [],
        unreviewedFeedbackCount: 1,
        feedbackInbox: [{
          session: sessionWithFeedback(),
          feedback: sessionWithFeedback().feedback[0],
        }],
      }),
    );

    expect(html).toContain('id="validation"');
    expect(html).not.toContain(" open");
    expect(html).toContain("朋友怎么说");
    expect(html).toContain("看回放");
    expect(html).toContain("第二回合有没有张力");
    expect(html).not.toContain("hypothesis-question");
    expect(html).not.toContain("记下问题和结论");
    expect(html).not.toContain("记录设计假设");
    expect(html).not.toContain("用这局反馈记录结论");
    expect(html).not.toContain("validation-finding");
  });
});
