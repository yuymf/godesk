import type {
  PlayableBuild,
  SessionFeedback,
  SharedSession,
} from "./project-contract";

type FeedbackInboxEntry = {
  session: SharedSession;
  feedback: SessionFeedback;
};

type StudioValidationPanelProps = {
  unreviewedFeedbackCount: number;
  feedbackInbox: FeedbackInboxEntry[];
  builds: PlayableBuild[];
};

export function StudioValidationPanel({
  unreviewedFeedbackCount,
  feedbackInbox,
  builds,
}: StudioValidationPanelProps) {
  return (
    <details className="validation-workflow" id="validation">
      <summary className="studio-section-heading">
        <div>
          <h2>朋友怎么说</h2>
        </div>
        <span className="validation-count">
          {unreviewedFeedbackCount ? `${unreviewedFeedbackCount} 条待看` : "可选"}
        </span>
      </summary>
      <p className="workflow-hint">
        朋友玩过之后，评论会出现在这里。这是改下一版的参考，不是这局游戏成不成功的证明。
      </p>
      <section className="feedback-inbox" aria-labelledby="feedback-inbox-title">
        <header>
          <div>
            <h3 id="feedback-inbox-title">朋友刚说的</h3>
          </div>
          <strong>{unreviewedFeedbackCount} 条还没看</strong>
        </header>
        {feedbackInbox.length ? (
          <ul>
            {feedbackInbox.map(({ session, feedback }) => {
              const build = builds.find((candidate) => candidate.id === session.buildId);
              const actionLabel = build?.ruleSystem.actions.find(
                (action) => action.id === feedback.moment.actionId,
              )?.label ?? feedback.moment.actionId;
              return (
                <li key={feedback.id}>
                  <div className="feedback-inbox-rating" aria-label={`${feedback.rating} / 5`}>
                    {"★".repeat(feedback.rating)}{"☆".repeat(5 - feedback.rating)}
                  </div>
                  <blockquote>{feedback.comment}</blockquote>
                  <p>
                    座位 {feedback.seat} · 行动 #{feedback.moment.actionSequence} {actionLabel}
                  </p>
                  <small>
                    {session.experiment
                      ? `想听：${session.experiment.question}`
                      : "普通一局，没有指定问题"}
                  </small>
                  <div className="feedback-inbox-actions">
                    <a href={session.replayUrl}>看回放</a>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="feedback-inbox-empty">
            <strong>还没有朋友留言。</strong>
            <p>发布邀请链接后，朋友完成一次行动就能打分和评论。</p>
            <a href="#play">去发布邀请链接</a>
          </div>
        )}
      </section>
    </details>
  );
}
