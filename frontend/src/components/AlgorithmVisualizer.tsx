import { useEffect, useMemo, useState, type CSSProperties } from "react";

import {
  getAlgorithmVisualization,
  type AlgorithmVisualStep,
  type VisualCell,
  type VisualPointer,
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
  return (
    <div className="visual-grid" style={{ "--visual-cols": grid[0]?.length ?? 1 } as CSSProperties}>
      {grid.flatMap((row, rowIndex) => row.map((cell, colIndex) => (
        <div className={cell.state ? `visual-cell ${cell.state}` : "visual-cell"} key={`${rowIndex}-${colIndex}`}>
          <span>{cell.value}</span>
        </div>
      )))}
    </div>
  );
}

function DpVisual({ table, activeCell }: { table: Array<Array<number | null>>; activeCell?: { row: number; col: number } }) {
  return (
    <div className="visual-grid dp-grid" style={{ "--visual-cols": table[0]?.length ?? 1 } as CSSProperties}>
      {table.flatMap((row, rowIndex) => row.map((value, colIndex) => {
        const active = activeCell?.row === rowIndex && activeCell.col === colIndex;
        return (
          <div className={active ? "visual-cell active" : value === null ? "visual-cell muted" : "visual-cell done"} key={`${rowIndex}-${colIndex}`}>
            <span>{value ?? "-"}</span>
          </div>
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

function StaticVisual({ problem, locale }: { problem?: ProblemDetail; locale: Locale }) {
  const visual = getVisualSpec(problem);
  return (
    <section className="visual-panel" aria-label={localeText(locale, { zh: "图形化讲解", en: "Visual explanation" })}>
      <h3>{localeText(locale, visual.title)}</h3>
      <div className="visual-flow">
        {localeValue(locale, visual.steps).map((step, index) => (
          <div className="visual-step" key={step}>
            <span>{index + 1}</span>
            <p>{step}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function StepStage({ locale, step }: { locale: Locale; step: AlgorithmVisualStep }) {
  return (
    <div className="visual-stage">
      {step.array ? <LinearVisual values={step.array} pointers={step.pointers} /> : null}
      {step.chars ? <LinearVisual values={step.chars} pointers={step.pointers} windowRange={step.window} /> : null}
      {step.hashRows ? <HashVisual rows={step.hashRows} /> : null}
      {step.grid ? <GridVisual grid={step.grid} /> : null}
      {step.dp ? <DpVisual table={step.dp} activeCell={step.activeCell} /> : null}
      {step.stack ? <StackVisual locale={locale} stack={step.stack} /> : null}
      {step.queue ? (
        <div className="visual-queue">
          {step.queue.map((item) => <span key={item}>{item}</span>)}
        </div>
      ) : null}
      {step.result ? <div className="visual-result">{step.result}</div> : null}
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
  }, [demo?.slug]);

  useEffect(() => {
    if (!playing || !demo) return undefined;
    const timer = window.setInterval(() => {
      setStepIndex((value) => (value >= demo.steps.length - 1 ? 0 : value + 1));
    }, 1200);
    return () => window.clearInterval(timer);
  }, [demo, playing]);

  if (!demo) return <StaticVisual problem={problem} locale={locale} />;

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
      <div className="visual-demo-meta">
        {demo.templateName ? <span>{localeText(locale, { zh: "模板", en: "Template" })}: {localeText(locale, demo.templateName)}</span> : null}
        <span>{demo.input}</span>
        <span>{localeText(locale, demo.invariant)}</span>
      </div>
      <StepStage locale={locale} step={step} />
      <div className="visual-narration" aria-live="polite">
        <strong>{localeText(locale, step.title)}</strong>
        <p>{localeText(locale, step.description)}</p>
      </div>
      <div className="visual-controls">
        <button disabled={atStart} onClick={() => setStepIndex((value) => Math.max(0, value - 1))}>
          {localeText(locale, { zh: "上一步", en: "Previous" })}
        </button>
        <button onClick={() => setPlaying((value) => !value)}>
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
