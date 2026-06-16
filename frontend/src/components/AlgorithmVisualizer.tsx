import { useEffect, useMemo, useState, type CSSProperties } from "react";

import {
  getAlgorithmVisualization,
  type AlgorithmVisualization,
  type AlgorithmVisualStep,
  type VisualBitRow,
  type VisualCell,
  type VisualDsuRow,
  type VisualGraphEdge,
  type VisualGraphNode,
  type VisualPointer,
  type VisualTopoState,
  type VisualVariable,
} from "../lib/algorithmVisualizations";
import { localeText, localeValue, type Locale } from "../lib/i18n";
import { getVisualSpec } from "../lib/problemModes";
import type { ProblemDetail } from "../lib/schemas";

function pointerLabels(pointers: VisualPointer[] | undefined, index: number): string {
  return pointers?.filter((pointer) => pointer.index === index).map((pointer) => pointer.label).join(" / ") ?? "";
}

function cellClass(cell: VisualCell, index: number, windowRange?: { start: number; end: number }): string {
  const inWindow = windowRange && index >= windowRange.start && index <= windowRange.end;
  return ["visual-cell", cell.state ?? "", inWindow ? "in-window" : ""].filter(Boolean).join(" ");
}

function LinearVisual({
  values,
  pointers,
  windowRange,
}: {
  values: VisualCell[];
  pointers?: VisualPointer[];
  windowRange?: { start: number; end: number };
}) {
  if (!values.length) return null;
  return (
    <div className="visual-linear">
      {values.map((cell, index) => {
        const labels = pointerLabels(pointers, index);
        return (
          <div className={cellClass(cell, index, windowRange)} key={`${cell.value}-${index}`}>
            <span>{cell.value}</span>
            {labels ? <small>{labels}</small> : null}
          </div>
        );
      })}
    </div>
  );
}

function HashVisual({ rows }: { rows: NonNullable<AlgorithmVisualStep["hashRows"]> }) {
  if (!rows.length) return null;
  return (
    <div className="visual-hash-table">
      {rows.map((row) => (
        <div className={row.state ? `visual-hash-row ${row.state}` : "visual-hash-row"} key={`${row.key}-${row.value}`}>
          <span>{row.key}</span>
          <strong>{row.value}</strong>
        </div>
      ))}
    </div>
  );
}

function GridVisual({ grid }: { grid: VisualCell[][] }) {
  if (!grid.length) return null;
  const colCount = Math.max(1, ...grid.map((row) => row.length));
  const paddedCells = grid.flatMap((row, rowIndex) => (
    Array.from({ length: colCount }, (_, colIndex) => ({
      cell: row[colIndex] ?? { value: "", state: "muted" as const },
      key: `${rowIndex}-${colIndex}`,
    }))
  ));
  return (
    <div className="visual-grid" style={{ "--visual-cols": colCount } as CSSProperties}>
      {paddedCells.map(({ cell, key }) => (
        <div className={cell.state ? `visual-cell ${cell.state}` : "visual-cell"} key={key}>
          <span>{cell.value}</span>
        </div>
      ))}
    </div>
  );
}

function cellRefKey(cell: { row: number; col: number }): string {
  return `${cell.row}:${cell.col}`;
}

function DpVisual({
  table,
  activeCell,
  dependencies,
  rows,
  cols,
}: {
  table: NonNullable<AlgorithmVisualStep["dp"]>;
  activeCell?: { row: number; col: number };
  dependencies?: Array<{ row: number; col: number }>;
  rows?: string[];
  cols?: string[];
}) {
  if (!table.length) return null;
  const dependencyKeys = new Set((dependencies ?? []).map(cellRefKey));
  const hasLabels = Boolean(rows?.length || cols?.length);
  const hasAxisColumn = Boolean(rows?.length || cols?.length);
  const dataColCount = Math.max(1, cols?.length ?? 0, ...table.map((row) => row.length));
  const colCount = dataColCount + (hasAxisColumn ? 1 : 0);
  return (
    <div className={hasLabels ? "visual-grid dp-grid labeled" : "visual-grid dp-grid"} style={{ "--visual-cols": colCount } as CSSProperties}>
      {hasAxisColumn ? <div className="visual-axis-cell" /> : null}
      {hasAxisColumn ? Array.from({ length: dataColCount }, (_, index) => (
        <div className="visual-axis-cell" key={`col-${index}`}>{cols?.[index] ?? ""}</div>
      )) : null}
      {table.flatMap((row, rowIndex) => Array.from({ length: dataColCount }, (_, colIndex) => {
        const value = row[colIndex] ?? null;
        const active = activeCell?.row === rowIndex && activeCell.col === colIndex;
        const dependency = dependencyKeys.has(`${rowIndex}:${colIndex}`);
        return (
          [
            colIndex === 0 && hasAxisColumn ? <div className="visual-axis-cell" key={`row-${rowIndex}`}>{rows?.[rowIndex] ?? ""}</div> : null,
            <div className={active ? "visual-cell active" : dependency ? "visual-cell candidate" : value === null ? "visual-cell muted" : "visual-cell done"} key={`${rowIndex}-${colIndex}`}>
              <span>{value ?? "-"}</span>
            </div>,
          ]
        );
      }))}
    </div>
  );
}

function StackVisual({ locale, stack }: { locale: Locale; stack: NonNullable<AlgorithmVisualStep["stack"]> }) {
  return (
    <div className="visual-stack">
      {stack.length ? stack.map((item) => (
        <div className={item.state ? `visual-stack-item ${item.state}` : "visual-stack-item"} key={`${item.index}-${item.value}`}>
          <span>{item.value}</span>
          <small>i={item.index}</small>
        </div>
      )) : <span className="muted">{localeText(locale, { zh: "空", en: "empty" })}</span>}
    </div>
  );
}

function VariablesVisual({ variables }: { variables: VisualVariable[] }) {
  if (!variables.length) return null;
  return (
    <div className="visual-variables">
      {variables.map((item) => (
        <div className={item.changed ? "visual-variable changed" : "visual-variable"} key={item.name}>
          <span>{item.name}</span>
          <strong>{item.value}</strong>
        </div>
      ))}
    </div>
  );
}

function GraphVisual({ graph }: { graph: { nodes: VisualGraphNode[]; edges: VisualGraphEdge[]; frontier?: string[] } }) {
  if (!graph.nodes.length && !graph.edges.length && !graph.frontier?.length) return null;
  const stateByNode = new Map(graph.nodes.map((node) => [node.id, node.state]));
  return (
    <div className="visual-graph-pane">
      <div className="visual-graph-nodes">
        {graph.nodes.map((node) => (
          <span className={node.state ? `visual-graph-node ${node.state}` : "visual-graph-node"} key={node.id}>
            {node.label ?? node.id}
          </span>
        ))}
      </div>
      <div className="visual-graph-edges">
        {graph.edges.map((edge, index) => {
          const inherited = edge.state ?? stateByNode.get(edge.to);
          return (
            <span className={inherited ? `visual-graph-edge ${inherited}` : "visual-graph-edge"} key={`${edge.from}-${edge.to}-${index}`}>
              {edge.from}{" -> "}{edge.to}{edge.label ? ` (${edge.label})` : ""}
            </span>
          );
        })}
      </div>
      {graph.frontier?.length ? (
        <div className="visual-queue">
          {graph.frontier.map((item, index) => <span key={`${item}-${index}`}>{item}</span>)}
        </div>
      ) : null}
    </div>
  );
}

function DsuVisual({ rows }: { rows: VisualDsuRow[] }) {
  if (!rows.length) return null;
  return (
    <div className="visual-dsu">
      {rows.map((row) => (
        <div className={row.state ? `visual-dsu-row ${row.state}` : "visual-dsu-row"} key={row.node}>
          <span>{row.node}</span>
          <strong>{row.parent}</strong>
          {row.rank ? <small>{row.rank}</small> : null}
        </div>
      ))}
    </div>
  );
}

function BitVisual({ locale, rows }: { locale: Locale; rows: VisualBitRow[] }) {
  if (!rows.length) return null;
  const bitCount = Math.max(...rows.map((row) => row.bits.length));
  return (
    <div className="visual-bit-table" style={{ "--visual-bit-cols": bitCount } as CSSProperties}>
      {rows.map((row) => {
        const changed = new Set(row.changedBits ?? []);
        return (
          <div className={row.state ? `visual-bit-row ${row.state}` : "visual-bit-row"} key={`${row.label}-${row.bits.join("")}`}>
            <div className="visual-bit-label">
              <strong>{row.label}</strong>
              {row.value ? <span>{row.value}</span> : null}
            </div>
            <div className="visual-bit-cells">
              {row.bits.map((bit, index) => (
                <span className={changed.has(index) ? "visual-bit-cell changed" : "visual-bit-cell"} key={`${row.label}-${index}`}>
                  {bit}
                </span>
              ))}
            </div>
            {row.note ? <small>{typeof row.note === "string" ? row.note : localeText(locale, row.note)}</small> : null}
          </div>
        );
      })}
    </div>
  );
}

function LabeledPills({ label, items, muted = false }: { label: string; items?: string[]; muted?: boolean }) {
  return (
    <div className={muted ? "visual-pill-row muted" : "visual-pill-row"}>
      <span>{label}</span>
      <div>
        {items?.length ? items.map((item, index) => <strong key={`${item}-${index}`}>{item}</strong>) : <em>-</em>}
      </div>
    </div>
  );
}

function TopoVisual({ locale, topo }: { locale: Locale; topo: VisualTopoState }) {
  if (!topo.nodes.length && !topo.edges.length && !topo.queue?.length && !topo.order?.length) return null;
  return (
    <div className="visual-topo">
      <div className="visual-topo-nodes">
        {topo.nodes.map((node) => (
          <div className={node.state ? `visual-topo-node ${node.state}` : "visual-topo-node"} key={node.id}>
            <strong>{node.id}</strong>
            <span>{localeText(locale, { zh: "入度", en: "in" })} {node.indegree}</span>
            {node.note ? <small>{node.note}</small> : null}
          </div>
        ))}
      </div>
      {topo.edges.length ? (
        <div className="visual-graph-edges">
          {topo.edges.map((edge, index) => (
            <span className={edge.state ? `visual-graph-edge ${edge.state}` : "visual-graph-edge"} key={`${edge.from}-${edge.to}-${index}`}>
              {edge.from}{" -> "}{edge.to}{edge.label ? ` (${edge.label})` : ""}
            </span>
          ))}
        </div>
      ) : null}
      {topo.released?.length ? (
        <div className="visual-topo-release">
          {topo.released.map((item) => (
            <span className={item.state ? item.state : ""} key={item.node}>
              {item.node}: {item.before ?? "?"}{" -> "}{item.after ?? "?"}
            </span>
          ))}
        </div>
      ) : null}
      <div className="visual-topo-status">
        <LabeledPills label={localeText(locale, { zh: "当前弹出", en: "Current" })} items={topo.current ? [topo.current] : []} />
        <LabeledPills label={localeText(locale, { zh: "队列", en: "Queue" })} items={topo.queue} />
        <LabeledPills label={localeText(locale, { zh: "输出序列", en: "Order" })} items={topo.order} />
      </div>
      {topo.invalid ? <div className="visual-result blocked">{topo.invalid}</div> : null}
    </div>
  );
}

function StaticVisual({ problem, locale }: { problem?: ProblemDetail; locale: Locale }) {
  const visual = getVisualSpec(problem);
  return (
    <section className="visual-panel" aria-label={localeText(locale, { zh: "图形化讲解", en: "Visual explanation" })}>
      <h3>{localeText(locale, visual.title)}</h3>
      <ol className="visual-flow">
        {localeValue(locale, visual.steps).map((step, index) => (
          <li className="visual-step" key={step}>
            <span>{index + 1}</span>
            <p>{step}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function StepStage({ locale, step }: { locale: Locale; step: AlgorithmVisualStep }) {
  const stageLabel = [
    localeText(locale, { zh: "当前可视化状态", en: "Current visualization state" }),
    localeText(locale, step.title),
    step.operation ? localeText(locale, step.operation) : "",
    step.decision ? localeText(locale, step.decision) : "",
    step.delta ? localeText(locale, step.delta) : "",
    step.result ?? "",
  ].filter((item) => item.trim()).join(" · ");

  return (
    <div className="visual-stage" role="group" tabIndex={0} aria-label={stageLabel}>
      {step.bitRows?.length ? <BitVisual locale={locale} rows={step.bitRows} /> : null}
      {step.array?.length ? <LinearVisual values={step.array} pointers={step.pointers} /> : null}
      {step.chars?.length ? <LinearVisual values={step.chars} pointers={step.pointers} windowRange={step.window} /> : null}
      {step.grid?.length ? <GridVisual grid={step.grid} /> : null}
      {step.dp?.length ? <DpVisual table={step.dp} activeCell={step.activeCell} dependencies={step.dependencies} rows={step.dpRows} cols={step.dpCols} /> : null}
      {step.graph ? <GraphVisual graph={step.graph} /> : null}
      {step.topo ? <TopoVisual locale={locale} topo={step.topo} /> : null}
      {step.hashRows?.length ? <HashVisual rows={step.hashRows} /> : null}
      {step.stack ? <StackVisual locale={locale} stack={step.stack} /> : null}
      {step.dsu?.length ? <DsuVisual rows={step.dsu} /> : null}
      {step.variables?.length ? <VariablesVisual variables={step.variables} /> : null}
      {step.queue?.length ? (
        <div className="visual-queue">
          {step.queue.map((item, index) => <span key={`${item}-${index}`}>{item}</span>)}
        </div>
      ) : null}
      {step.result ? <div className="visual-result">{step.result}</div> : null}
    </div>
  );
}

function insightText(locale: Locale, value?: { zh: string; en?: string }): string {
  return value ? localeText(locale, value) : "";
}

function StepInsights({ locale, step }: { locale: Locale; step: AlgorithmVisualStep }) {
  const items = [
    { label: localeText(locale, { zh: "动作", en: "Operation" }), value: insightText(locale, step.operation) },
    { label: localeText(locale, { zh: "判断", en: "Decision" }), value: insightText(locale, step.decision) },
    { label: localeText(locale, { zh: "变化", en: "Delta" }), value: insightText(locale, step.delta) },
  ].filter((item) => item.value.trim());

  if (!items.length) return null;
  return (
    <div className="visual-insights">
      {items.map((item) => (
        <div className="visual-insight" key={item.label}>
          <span>{item.label}</span>
          <strong>{item.value}</strong>
        </div>
      ))}
    </div>
  );
}

function VisualMeta({ demo, locale }: { demo: AlgorithmVisualization; locale: Locale }) {
  const items = [
    demo.fitLabel ? { label: localeText(locale, { zh: "来源", en: "Source" }), value: localeText(locale, demo.fitLabel), compact: true } : null,
    demo.templateName ? { label: localeText(locale, { zh: "模板", en: "Template" }), value: localeText(locale, demo.templateName), compact: true } : null,
    { label: localeText(locale, { zh: "输入", en: "Input" }), value: demo.input, compact: false },
    { label: localeText(locale, { zh: "不变量", en: "Invariant" }), value: localeText(locale, demo.invariant), compact: false },
  ].filter((item): item is { label: string; value: string; compact: boolean } => Boolean(item));

  return (
    <div className="visual-demo-meta">
      {items.map((item) => (
        <div className={item.compact ? "visual-demo-meta-item compact" : "visual-demo-meta-item"} key={item.label}>
          <span>{item.label}</span>
          <strong>{item.value}</strong>
        </div>
      ))}
    </div>
  );
}

export function AlgorithmVisualizer({ problem, locale }: { problem?: ProblemDetail; locale: Locale }) {
  const demo = useMemo(() => getAlgorithmVisualization(problem), [problem]);
  const [stepIndex, setStepIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    setStepIndex(0);
    setPlaying(false);
  }, [demo]);

  useEffect(() => {
    if (!demo) return;
    setStepIndex((value) => Math.min(Math.max(value, 0), Math.max(demo.steps.length - 1, 0)));
    if (demo.steps.length <= 1) setPlaying(false);
  }, [demo?.steps.length]);

  useEffect(() => {
    if (!playing || !demo || !demo.steps.length) return undefined;
    const timer = window.setInterval(() => {
      setStepIndex((value) => (value >= demo.steps.length - 1 ? 0 : value + 1));
    }, 1200);
    return () => window.clearInterval(timer);
  }, [demo, playing]);

  if (!demo || !demo.steps.length) return <StaticVisual problem={problem} locale={locale} />;

  const step = demo.steps[stepIndex] ?? demo.steps[0];
  const atStart = stepIndex === 0;
  const atEnd = stepIndex === demo.steps.length - 1;

  return (
    <section className="visual-panel algorithm-visualizer" aria-label={localeText(locale, { zh: "交互式算法可视化", en: "Interactive algorithm visualization" })}>
      <div className="visual-header">
        <div>
          <p className="eyebrow">{localeText(locale, { zh: "可视化", en: "Visual" })} · {demo.complexity}</p>
          <h3>{localeText(locale, demo.title)}</h3>
          <p>{localeText(locale, demo.subtitle)}</p>
        </div>
        <strong>{stepIndex + 1}/{demo.steps.length}</strong>
      </div>
      <VisualMeta demo={demo} locale={locale} />
      <div className="visual-narration" aria-live="polite">
        <strong>{localeText(locale, step.title)}</strong>
        <p>{localeText(locale, step.description)}</p>
      </div>
      <StepInsights locale={locale} step={step} />
      <StepStage locale={locale} step={step} />
      <div className="visual-controls">
        <button disabled={atStart} onClick={() => setStepIndex((value) => Math.max(0, value - 1))}>
          {localeText(locale, { zh: "上一步", en: "Previous" })}
        </button>
        <button aria-pressed={playing} onClick={() => setPlaying((value) => !value)}>
          {playing ? localeText(locale, { zh: "暂停", en: "Pause" }) : localeText(locale, { zh: "播放", en: "Play" })}
        </button>
        <button disabled={atEnd} onClick={() => setStepIndex((value) => Math.min(demo.steps.length - 1, value + 1))}>
          {localeText(locale, { zh: "下一步", en: "Next" })}
        </button>
        <button onClick={() => { setPlaying(false); setStepIndex(0); }}>
          {localeText(locale, { zh: "重置", en: "Reset" })}
        </button>
        <input
          aria-label={localeText(locale, { zh: "选择步骤", en: "Choose step" })}
          aria-valuetext={localeText(locale, step.title)}
          max={demo.steps.length - 1}
          min={0}
          type="range"
          value={stepIndex}
          onChange={(event) => {
            setPlaying(false);
            setStepIndex(Number(event.target.value));
          }}
        />
      </div>
    </section>
  );
}
