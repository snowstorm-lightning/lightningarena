import { useEffect, useMemo, useState } from "react";
import { Background, Controls, MarkerType, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import type { ProblemListItem } from "../lib/schemas";
import { hasAlgorithmVisualization } from "../lib/algorithmVisualizations";
import {
  LEARNING_RELATIONS,
  LEARNING_TOPIC_BY_ID,
  LEARNING_TOPICS,
  type LearningTopic,
  type LearningTopicLevel,
  recommendedTopicProblems,
  topicCompletion,
} from "../lib/learningPath";
import { localeText, localizeDifficulty, localizedProblem, type Locale } from "../lib/i18n";

const LEVEL_LABELS: Record<LearningTopicLevel, { zh: string; en: string }> = {
  foundation: { zh: "基础", en: "Foundation" },
  core: { zh: "核心", en: "Core" },
  advanced: { zh: "进阶", en: "Advanced" },
};

const LEVEL_CLASS: Record<LearningTopicLevel, string> = {
  foundation: "foundation",
  core: "core",
  advanced: "advanced",
};

type DetailDrawerState = "closed" | "open" | "closing";
const DETAIL_DRAWER_ANIMATION_MS = 160;

function topicLabel(topic: LearningTopic, locale: Locale): string {
  return localeText(locale, topic.label);
}

function topicTags(topic: LearningTopic): string {
  return topic.tags.slice(0, 2).join(", ");
}

function learningStatus(completed: number, total: number, locale: Locale): string {
  if (total === 0) return localeText(locale, { zh: "待补题", en: "Needs problems" });
  if (completed === 0) return localeText(locale, { zh: "未开始", en: "Not started" });
  if (completed >= total) return localeText(locale, { zh: "已掌握", en: "Mastered" });
  return localeText(locale, { zh: "进行中", en: "In progress" });
}

export function TrainingGraph({
  problems,
  locale,
  onPracticeTopic,
  onOpenProblem,
  onOpenVisualProblem,
}: {
  problems: ProblemListItem[];
  locale: Locale;
  onPracticeTopic: (topic: LearningTopic) => void;
  onOpenProblem: (id: string) => void;
  onOpenVisualProblem?: (id: string) => void;
}) {
  const defaultTopic = useMemo(() => {
    return LEARNING_TOPICS.find((topic) => {
      const metrics = topicCompletion(problems, topic);
      return metrics.total > 0 && metrics.completed < metrics.total;
    }) ?? LEARNING_TOPICS[0];
  }, [problems]);
  const [selectedTopicId, setSelectedTopicId] = useState(defaultTopic?.id ?? LEARNING_TOPICS[0].id);
  const [detailDrawerState, setDetailDrawerState] = useState<DetailDrawerState>("closed");
  const selectedTopic = LEARNING_TOPIC_BY_ID[selectedTopicId] ?? defaultTopic ?? LEARNING_TOPICS[0];
  const detailOpen = detailDrawerState === "open";
  const detailVisible = detailDrawerState !== "closed";
  const selectedMetrics = topicCompletion(problems, selectedTopic);
  const recommended = recommendedTopicProblems(problems, selectedTopic).slice(0, 6);
  const firstRecommended = recommended.find((problem) => !problem.is_completed) ?? recommended[0];
  const firstVisual = recommended.find((problem) => hasAlgorithmVisualization(problem));
  const prerequisites = selectedTopic.prerequisiteIds
    .map((topicId) => LEARNING_TOPIC_BY_ID[topicId])
    .filter(Boolean);
  const nextTopics = LEARNING_RELATIONS
    .filter((relation) => relation.source === selectedTopic.id)
    .map((relation) => LEARNING_TOPIC_BY_ID[relation.target])
    .filter(Boolean);

  useEffect(() => {
    if (detailDrawerState !== "closing") return;
    const timer = window.setTimeout(() => setDetailDrawerState("closed"), DETAIL_DRAWER_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [detailDrawerState]);

  const nodes: Node[] = useMemo(() => LEARNING_TOPICS.map((topic) => {
    const metrics = topicCompletion(problems, topic);
    const selected = topic.id === selectedTopic.id;
    const progressWidth = `${metrics.percent}%`;
    return {
      id: topic.id,
      type: "default",
      position: topic.position,
      style: {
        width: 230,
        border: "none",
        padding: 0,
        background: "transparent",
      },
      data: {
        label: (
          <button
            className={`graph-node learning-node ${LEVEL_CLASS[topic.level]} ${selected ? "active" : ""}`}
            title={localeText(locale, { zh: `查看${topicLabel(topic, locale)}学习路径`, en: `Open ${topicLabel(topic, locale)} learning path` })}
            onClick={() => {
              setSelectedTopicId(topic.id);
              setDetailDrawerState("open");
            }}
          >
            <span className="learning-node-level">{localeText(locale, LEVEL_LABELS[topic.level])}</span>
            <strong>{topicLabel(topic, locale)}</strong>
            <span>{topicTags(topic)}</span>
            <span>{metrics.completed}/{Math.max(metrics.total, 1)} {localeText(locale, { zh: "掌握", en: "done" })}</span>
            <span className="learning-node-progress" aria-hidden="true">
              <i style={{ width: progressWidth }} />
            </span>
          </button>
        ),
      },
    };
  }), [locale, problems, selectedTopic.id]);

  const edges: Edge[] = useMemo(() => LEARNING_RELATIONS.map((relation) => ({
    id: relation.id,
    source: relation.source,
    target: relation.target,
    label: localeText(locale, relation.label),
    className: `learning-edge ${relation.kind}`,
    markerEnd: { type: MarkerType.ArrowClosed },
    type: "smoothstep",
  })), [locale]);

  const closeDetailDrawer = () => {
    setDetailDrawerState((current) => current === "closed" ? "closed" : "closing");
  };

  const detailPanel = detailVisible ? (
    <aside
      id="learning-topic-detail"
      className={detailDrawerState === "closing" ? "learning-detail-panel closing" : "learning-detail-panel"}
      aria-label={localeText(locale, { zh: "知识点详情", en: "Topic details" })}
    >
      <div className="learning-detail-heading">
        <div className="learning-detail-kicker">
          <span className={`learning-level ${LEVEL_CLASS[selectedTopic.level]}`}>{localeText(locale, LEVEL_LABELS[selectedTopic.level])}</span>
          <button
            type="button"
            className="learning-detail-close"
            aria-label={localeText(locale, { zh: "关闭知识点详情", en: "Close topic details" })}
            onClick={closeDetailDrawer}
          >
            <span aria-hidden="true">x</span>
          </button>
        </div>
        <h2>{topicLabel(selectedTopic, locale)}</h2>
        <p>{localeText(locale, selectedTopic.summary)}</p>
      </div>
      <div className="learning-metrics" aria-label={localeText(locale, { zh: "学习进度", en: "Learning progress" })}>
        <span><strong>{selectedMetrics.total}</strong>{localeText(locale, { zh: "题", en: "problems" })}</span>
        <span><strong>{selectedMetrics.completed}</strong>{localeText(locale, { zh: "已完成", en: "done" })}</span>
        <span><strong>{selectedMetrics.percent}%</strong>{learningStatus(selectedMetrics.completed, selectedMetrics.total, locale)}</span>
        <span><strong>{selectedMetrics.visual}</strong>{localeText(locale, { zh: "可视化", en: "visual" })}</span>
      </div>
      <section className="learning-detail-section">
        <h3>{localeText(locale, { zh: "核心模式", en: "Core pattern" })}</h3>
        <p>{localeText(locale, selectedTopic.pattern)}</p>
      </section>
      <section className="learning-detail-section">
        <h3>{localeText(locale, { zh: "先修与下一步", en: "Prereqs & next" })}</h3>
        <div className="learning-chip-row">
          {prerequisites.length ? prerequisites.map((topic) => (
            <button
              key={topic.id}
              onClick={() => {
                setSelectedTopicId(topic.id);
                setDetailDrawerState("open");
              }}
            >
              {topicLabel(topic, locale)}
            </button>
          )) : <span>{localeText(locale, { zh: "无需先修，适合作为入口。", en: "No prerequisite; good starting point." })}</span>}
        </div>
        <div className="learning-chip-row">
          {nextTopics.length ? nextTopics.map((topic) => (
            <button
              key={topic.id}
              onClick={() => {
                setSelectedTopicId(topic.id);
                setDetailDrawerState("open");
              }}
            >
              {topicLabel(topic, locale)}
            </button>
          )) : <span>{localeText(locale, { zh: "这是当前路径的高阶节点。", en: "This is an advanced endpoint in the current path." })}</span>}
        </div>
      </section>
      <section className="learning-detail-section">
        <h3>{localeText(locale, { zh: "常见陷阱", en: "Common traps" })}</h3>
        <ul>
          {selectedTopic.pitfalls.map((pitfall) => <li key={pitfall.zh}>{localeText(locale, pitfall)}</li>)}
        </ul>
      </section>
      <section className="learning-detail-section">
        <h3>{localeText(locale, { zh: "推荐顺序", en: "Recommended order" })}</h3>
        <div className="learning-problem-list">
          {recommended.length ? recommended.map((problem) => {
            const displayProblem = localizedProblem(problem, locale);
            return (
              <button key={problem.id} className={problem.is_completed ? "learning-problem-row done" : "learning-problem-row"} onClick={() => onOpenProblem(problem.id)}>
                <span>
                  <strong>{displayProblem?.title ?? problem.title}</strong>
                  <small>{problem.slug}</small>
                </span>
                <span>{localizeDifficulty(problem.difficulty, locale)}</span>
                {hasAlgorithmVisualization(problem) ? <em>{localeText(locale, { zh: "可视化", en: "Visual" })}</em> : null}
              </button>
            );
          }) : <p>{localeText(locale, { zh: "当前题库还没有匹配题目。", en: "No matching problems in the current library." })}</p>}
        </div>
      </section>
      <div className="learning-actions">
        <button disabled={!firstRecommended} onClick={() => firstRecommended && onOpenProblem(firstRecommended.id)}>
          {localeText(locale, { zh: "开始学习", en: "Start learning" })}
        </button>
        <button onClick={() => onPracticeTopic(selectedTopic)}>
          {localeText(locale, { zh: "练习此知识点", en: "Practice topic" })}
        </button>
        <button disabled={!firstVisual} onClick={() => firstVisual && (onOpenVisualProblem ?? onOpenProblem)(firstVisual.id)}>
          {localeText(locale, { zh: "查看可视化题", en: "Open visual demo" })}
        </button>
      </div>
    </aside>
  ) : null;

  return (
    <main className="graph-page learning-graph-page" data-testid="training-graph">
      <section className="learning-flow-shell">
        <div className="learning-canvas-summary">
          <div>
            <span>{localeText(locale, { zh: "Learning path", en: "Learning path" })}</span>
            <strong>{localeText(locale, { zh: "知识图谱", en: "Knowledge Graph" })}</strong>
          </div>
          <p>{localeText(locale, {
            zh: "按先修、进阶和组合关系规划练习顺序，点击节点查看学习目标、推荐题和可视化入口。",
            en: "Plan practice through prerequisites, advances, and combined techniques. Select a node for goals, problems, and visual demos.",
          })}</p>
          <button
            type="button"
            className={detailOpen ? "learning-detail-toggle active" : "learning-detail-toggle"}
            aria-controls="learning-topic-detail"
            aria-expanded={detailOpen}
            onClick={() => {
              if (detailOpen) {
                closeDetailDrawer();
              } else {
                setDetailDrawerState("open");
              }
            }}
          >
            <span>{localeText(locale, { zh: detailOpen ? "收起详情" : "节点详情", en: detailOpen ? "Hide details" : "Node details" })}</span>
            <strong>{topicLabel(selectedTopic, locale)}</strong>
          </button>
        </div>
        <div className="learning-flow-canvas">
          <ReactFlow nodes={nodes} edges={edges} fitView fitViewOptions={{ padding: 0.12 }}>
            <Background gap={28} size={1.4} />
            <Controls />
          </ReactFlow>
          {detailPanel}
        </div>
      </section>
    </main>
  );
}
