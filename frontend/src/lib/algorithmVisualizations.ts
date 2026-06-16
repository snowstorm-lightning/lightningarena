import type { ProblemDetail, ProblemListItem } from "./schemas";
import type { Locale } from "./i18n";

type LocalizedString = Partial<Record<Locale, string>> & { zh: string };
type VisualProblem = Pick<ProblemDetail | ProblemListItem, "slug" | "tags"> & {
  title?: string;
  sample_testcases?: Array<{ input: string; output: string }>;
  visualization?: Record<string, unknown> | null;
};

export type AlgorithmVisualKind =
  | "bit"
  | "hash"
  | "pointers"
  | "window"
  | "binary"
  | "grid"
  | "dp"
  | "stack"
  | "tree"
  | "graph"
  | "topological"
  | "backtracking"
  | "heap"
  | "design"
  | "numeric"
  | "scan";

export type VisualPointer = {
  index: number;
  label: string;
};

export type VisualCell = {
  value: string;
  state?: "active" | "done" | "muted" | "match" | "candidate" | "blocked";
};

export type VisualVariable = {
  name: string;
  value: string;
  changed?: boolean;
};

export type VisualGraphNode = {
  id: string;
  label?: string;
  state?: VisualCell["state"];
};

export type VisualGraphEdge = {
  from: string;
  to: string;
  label?: string;
  state?: "active" | "done" | "muted" | "candidate" | "blocked";
};

export type VisualDsuRow = {
  node: string;
  parent: string;
  rank?: string;
  state?: VisualCell["state"];
};

export type VisualBitRow = {
  label: string;
  value?: string;
  bits: string[];
  changedBits?: number[];
  state?: VisualCell["state"];
  note?: string;
};

export type VisualTopoNode = {
  id: string;
  indegree: string;
  state?: VisualCell["state"];
  note?: string;
};

export type VisualTopoRelease = {
  node: string;
  before?: string;
  after?: string;
  state?: VisualCell["state"];
};

export type VisualTopoState = {
  nodes: VisualTopoNode[];
  edges: VisualGraphEdge[];
  queue?: string[];
  order?: string[];
  current?: string;
  released?: VisualTopoRelease[];
  invalid?: string;
};

export type VisualCellRef = {
  row: number;
  col: number;
};

export type VisualDpValue = string | number | null;

export type AlgorithmVisualStep = {
  title: LocalizedString;
  description: LocalizedString;
  operation?: LocalizedString;
  decision?: LocalizedString;
  delta?: LocalizedString;
  array?: VisualCell[];
  chars?: VisualCell[];
  pointers?: VisualPointer[];
  window?: { start: number; end: number };
  hashRows?: Array<{ key: string; value: string; state?: "active" | "match" | "muted" }>;
  grid?: VisualCell[][];
  dp?: VisualDpValue[][];
  dpRows?: string[];
  dpCols?: string[];
  activeCell?: VisualCellRef;
  dependencies?: VisualCellRef[];
  stack?: Array<{ index: number; value: string; state?: "active" | "done" }>;
  queue?: string[];
  variables?: VisualVariable[];
  graph?: { nodes: VisualGraphNode[]; edges: VisualGraphEdge[]; frontier?: string[] };
  dsu?: VisualDsuRow[];
  bitRows?: VisualBitRow[];
  topo?: VisualTopoState;
  result?: string;
};

export type AlgorithmVisualization = {
  slug: string;
  topicId: string;
  kind: AlgorithmVisualKind;
  source?: "curated" | "generated" | "template";
  fitLabel?: LocalizedString;
  templateName?: LocalizedString;
  title: LocalizedString;
  subtitle: LocalizedString;
  input: string;
  invariant: LocalizedString;
  complexity: string;
  steps: AlgorithmVisualStep[];
};

const VISUAL_KINDS = new Set<AlgorithmVisualKind>([
  "bit",
  "hash",
  "pointers",
  "window",
  "binary",
  "grid",
  "dp",
  "stack",
  "tree",
  "graph",
  "topological",
  "backtracking",
  "heap",
  "design",
  "numeric",
  "scan",
]);

function text(zh: string, en: string): LocalizedString {
  return { zh, en };
}

function cells(values: Array<string | number>, active: number[] = [], done: number[] = []): VisualCell[] {
  const activeSet = new Set(active);
  const doneSet = new Set(done);
  return values.map((value, index) => ({
    value: String(value),
    state: activeSet.has(index) ? "active" : doneSet.has(index) ? "done" : undefined,
  }));
}

function bitRow(label: string, value: string, bits: string, changedBits: number[] = [], state?: VisualCell["state"], note?: string): VisualBitRow {
  return {
    label,
    value,
    bits: bits.replace(/\s+/g, "").split(""),
    changedBits,
    state,
    note,
  };
}

function localized(value: unknown, fallback: string): LocalizedString {
  if (typeof value === "string" && value.trim()) {
    return { zh: value.trim(), en: value.trim() };
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const zh = typeof record.zh === "string" && record.zh.trim() ? record.zh.trim() : fallback;
    const en = typeof record.en === "string" && record.en.trim() ? record.en.trim() : zh;
    return { zh, en };
  }
  return { zh: fallback, en: fallback };
}

function safeCellState(value: unknown): VisualCell["state"] | undefined {
  return ["active", "done", "muted", "match", "candidate", "blocked"].includes(String(value))
    ? String(value) as VisualCell["state"]
    : undefined;
}

function stateCells(value: unknown): VisualCell[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item, index) => {
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      return {
        value: String(record.value ?? record.label ?? index),
        state: safeCellState(record.state),
      };
    }
    return { value: String(item) };
  });
}

function safeKind(value: unknown): AlgorithmVisualKind {
  return typeof value === "string" && VISUAL_KINDS.has(value as AlgorithmVisualKind)
    ? value as AlgorithmVisualKind
    : "scan";
}

function statePointers(value: unknown): VisualPointer[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item, index) => {
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      return {
        index: Number(record.index ?? index),
        label: String(record.label ?? `p${index + 1}`),
      };
    }
    return { index, label: String(item) };
  }).filter((pointer) => Number.isFinite(pointer.index));
}

function stateHashRows(value: unknown): AlgorithmVisualStep["hashRows"] | undefined {
  if (Array.isArray(value)) {
    return value.map((item, index) => {
      if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        return {
          key: String(record.key ?? index),
          value: String(record.value ?? ""),
          state: ["active", "match", "muted"].includes(String(record.state))
            ? String(record.state) as "active" | "match" | "muted"
            : undefined,
        };
      }
      return { key: String(index), value: String(item) };
    });
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).map(([key, item]) => ({ key, value: String(item) }));
  }
  if (typeof value === "string" && value.trim()) {
    return [{ key: "state", value: value.trim() }];
  }
  return undefined;
}

function stateGrid(value: unknown): VisualCell[][] | undefined {
  if (!Array.isArray(value) || !Array.isArray(value[0])) return undefined;
  return (value as unknown[][]).map((row) => row.map((item, index) => {
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      return {
        value: String(record.value ?? record.label ?? index),
        state: safeCellState(record.state),
      };
    }
    return { value: String(item) };
  }));
}

function stateStack(value: unknown): AlgorithmVisualStep["stack"] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item, index) => {
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      return {
        index: Number(record.index ?? index),
        value: String(record.value ?? record.label ?? item),
        state: ["active", "done"].includes(String(record.state)) ? String(record.state) as "active" | "done" : undefined,
      };
    }
    return { index, value: String(item) };
  });
}

function stateVariables(value: unknown): VisualVariable[] | undefined {
  if (Array.isArray(value)) {
    return value.map((item, index) => {
      if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        return {
          name: String(record.name ?? record.key ?? `v${index + 1}`),
          value: String(record.value ?? ""),
          changed: Boolean(record.changed),
        };
      }
      return { name: `v${index + 1}`, value: String(item) };
    });
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).map(([name, item]) => ({ name, value: String(item) }));
  }
  return undefined;
}

function stateDsu(value: unknown): VisualDsuRow[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item, index) => {
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      return {
        node: String(record.node ?? index),
        parent: String(record.parent ?? record.root ?? record.node ?? index),
        rank: record.rank === undefined ? undefined : String(record.rank),
        state: safeCellState(record.state),
      };
    }
    return { node: String(index), parent: String(item) };
  });
}

function safeEdgeState(value: unknown): VisualGraphEdge["state"] | undefined {
  return ["active", "done", "muted", "candidate", "blocked"].includes(String(value))
    ? String(value) as VisualGraphEdge["state"]
    : undefined;
}

function stateGraphEdges(value: unknown): VisualGraphEdge[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (item && typeof item === "object") {
      const edge = item as Record<string, unknown>;
      return {
        from: String(edge.from ?? edge.source ?? ""),
        to: String(edge.to ?? edge.target ?? ""),
        label: edge.label === undefined ? undefined : String(edge.label),
        state: safeEdgeState(edge.state),
      };
    }
    const [from = "", to = ""] = String(item).split("->");
    return { from: from.trim(), to: to.trim() };
  }).filter((edge) => edge.from && edge.to);
}

function stateGraph(value: unknown): AlgorithmVisualStep["graph"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const rawNodes = Array.isArray(record.nodes) ? record.nodes : [];
  const edges = stateGraphEdges(record.edges);
  if (!rawNodes.length && !edges.length) return undefined;
  const nodes: VisualGraphNode[] = rawNodes.map((item, index) => {
    if (item && typeof item === "object") {
      const node = item as Record<string, unknown>;
      return {
        id: String(node.id ?? node.value ?? index),
        label: node.label === undefined ? undefined : String(node.label),
        state: safeCellState(node.state),
      };
    }
    return { id: String(item), label: String(item) };
  });
  return {
    nodes,
    edges,
    frontier: Array.isArray(record.frontier) ? record.frontier.map(String) : undefined,
  };
}

function stateBitRows(value: unknown): VisualBitRow[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows = value.map((item, index) => {
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      const rawBits = record.bits ?? record.binary ?? record.value;
      const bits = Array.isArray(rawBits)
        ? rawBits.map(String)
        : String(rawBits ?? "").replace(/\s+/g, "").split("").filter(Boolean);
      return {
        label: String(record.label ?? record.name ?? `row ${index + 1}`),
        value: record.decimal === undefined && record.value === rawBits ? undefined : String(record.decimal ?? record.value ?? ""),
        bits,
        changedBits: Array.isArray(record.changedBits) ? record.changedBits.map(Number).filter(Number.isFinite) : undefined,
        state: safeCellState(record.state),
        note: record.note === undefined ? undefined : String(record.note),
      };
    }
    return { label: `row ${index + 1}`, bits: String(item).replace(/\s+/g, "").split("").filter(Boolean) };
  }).filter((row) => row.bits.length);
  return rows.length ? rows : undefined;
}

function stateTopo(value: unknown): VisualTopoState | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const indegree = record.indegree && typeof record.indegree === "object"
    ? record.indegree as Record<string, unknown>
    : {};
  const rawNodes = Array.isArray(record.nodes) ? record.nodes : Object.keys(indegree);
  const nodes: VisualTopoNode[] = rawNodes.map((item, index) => {
    if (item && typeof item === "object") {
      const node = item as Record<string, unknown>;
      const id = String(node.id ?? node.value ?? index);
      return {
        id,
        indegree: String(node.indegree ?? indegree[id] ?? "0"),
        state: safeCellState(node.state),
        note: node.note === undefined ? undefined : String(node.note),
      };
    }
    const id = String(item);
    return { id, indegree: String(indegree[id] ?? "0") };
  });
  const edges = stateGraphEdges(record.edges);
  if (!nodes.length && !edges.length) return undefined;
  const released = Array.isArray(record.released)
    ? record.released.map((item) => {
      if (item && typeof item === "object") {
        const release = item as Record<string, unknown>;
        return {
          node: String(release.node ?? release.id ?? ""),
          before: release.before === undefined ? undefined : String(release.before),
          after: release.after === undefined ? undefined : String(release.after),
          state: safeCellState(release.state),
        };
      }
      return { node: String(item) };
    }).filter((item) => item.node)
    : undefined;
  return {
    nodes,
    edges,
    queue: Array.isArray(record.queue) ? record.queue.map(String) : undefined,
    order: Array.isArray(record.order) ? record.order.map(String) : undefined,
    current: record.current === undefined ? undefined : String(record.current),
    released,
    invalid: record.invalid === undefined ? undefined : String(record.invalid),
  };
}

function stateCellRef(value: unknown): VisualCellRef | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const row = Number(record.row);
  const col = Number(record.col);
  return Number.isFinite(row) && Number.isFinite(col) ? { row, col } : undefined;
}

function stateCellRefs(value: unknown): VisualCellRef[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map(stateCellRef).filter((item): item is VisualCellRef => Boolean(item));
}

function stateWindow(value: unknown): AlgorithmVisualStep["window"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const start = Number(record.start ?? record.left ?? record.l);
  const end = Number(record.end ?? record.right ?? record.r);
  return Number.isFinite(start) && Number.isFinite(end) ? { start, end } : undefined;
}

function stateDp(value: unknown): VisualDpValue[][] | undefined {
  if (!Array.isArray(value) || !Array.isArray(value[0])) return undefined;
  return (value as unknown[][]).map((row) => row.map((item) => (
    item === null || typeof item === "number" || typeof item === "string" ? item : String(item)
  )));
}

function stateLabels(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.map(String) : undefined;
}

function externalVisualization(problem: VisualProblem): AlgorithmVisualization | null {
  const spec = problem.visualization;
  if (!spec || typeof spec !== "object") return null;
  const variant = Array.isArray(spec.variants)
    ? spec.variants.find((item) => item && typeof item === "object") as Record<string, unknown> | undefined
    : undefined;
  const source = variant ?? spec;
  const rawSteps = Array.isArray(source.steps) ? source.steps : [];
  if (rawSteps.length < 2) return null;
  const steps: AlgorithmVisualStep[] = rawSteps.slice(0, 8).map((item, index) => {
    const record = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const state = record.state && typeof record.state === "object" ? record.state as Record<string, unknown> : {};
    const visualStep: AlgorithmVisualStep = {
      title: localized(record.title, `Step ${index + 1}`),
      description: localized(record.description, ""),
      operation: localized(record.operation, ""),
      decision: localized(record.decision, ""),
      delta: localized(record.delta, ""),
    };
    visualStep.array = stateCells(state.array);
    visualStep.chars = stateCells(state.chars);
    visualStep.pointers = statePointers(state.pointers);
    visualStep.window = stateWindow(state.window);
    visualStep.hashRows = stateHashRows(state.hashRows ?? state.table ?? state.map);
    visualStep.grid = stateGrid(state.grid);
    visualStep.dp = stateDp(state.dp);
    visualStep.dpRows = stateLabels(state.dpRows ?? state.rows);
    visualStep.dpCols = stateLabels(state.dpCols ?? state.cols);
    visualStep.activeCell = stateCellRef(state.activeCell ?? state.active);
    visualStep.dependencies = stateCellRefs(state.dependencies);
    visualStep.stack = stateStack(state.stack);
    visualStep.queue = Array.isArray(state.queue) ? state.queue.map(String) : undefined;
    visualStep.variables = stateVariables(state.variables ?? state.vars);
    visualStep.graph = stateGraph(state.graph);
    visualStep.dsu = stateDsu(state.dsu ?? state.parents);
    visualStep.bitRows = stateBitRows(state.bitRows ?? state.bits);
    visualStep.topo = stateTopo(state.topo ?? state.topological);
    visualStep.result = typeof state.result === "string" ? state.result : undefined;
    if (!visualStep.array && !visualStep.chars && !visualStep.hashRows && !visualStep.grid && !visualStep.dp && !visualStep.stack && !visualStep.queue && !visualStep.variables && !visualStep.graph && !visualStep.dsu && !visualStep.bitRows && !visualStep.topo && !visualStep.result) {
      visualStep.result = typeof record.description === "string" ? record.description : undefined;
    }
    return visualStep;
  });
  return {
    slug: problem.slug,
    topicId: String(source.approach_key ?? source.template_key ?? "agent-visualization"),
    kind: safeKind(source.kind),
    source: "generated",
    fitLabel: text("题解匹配", "Solution-matched"),
    templateName: text("题解生成", "Solution-generated"),
    title: localized(source.title, `${problemTitle(problem)} visualization`),
    subtitle: localized(source.subtitle, "Step through the official solution."),
    input: typeof source.input === "string" && source.input.trim() ? source.input.trim() : sampleInput(problem, ""),
    invariant: localized(source.invariant, "Track the state defined by the official solution."),
    complexity: typeof source.complexity === "string" && source.complexity.trim() ? source.complexity.trim() : "see official solution",
    steps,
  };
}

function twoSumDemo(): AlgorithmVisualization {
  return {
    slug: "two-sum",
    topicId: "hashing",
    kind: "hash",
    title: text("两数之和：哈希扫描", "Two Sum: Hash Scan"),
    subtitle: text("边扫描边记录已经见过的值。", "Scan once while remembering values already seen."),
    input: "nums = [2, 7, 11, 15], target = 9",
    invariant: text("在处理 nums[i] 前，哈希表只保存 i 左侧的值。", "Before processing nums[i], the map only contains values to the left of i."),
    complexity: "O(n) time / O(n) space",
    steps: [
      {
        title: text("读取 2", "Read 2"),
        description: text("9 - 2 = 7 还没出现，把 2 -> 0 写入哈希表。", "9 - 2 = 7 has not appeared, so store 2 -> 0."),
        array: cells([2, 7, 11, 15], [0]),
        pointers: [{ index: 0, label: "i" }],
        hashRows: [{ key: "2", value: "0", state: "active" }],
      },
      {
        title: text("读取 7", "Read 7"),
        description: text("9 - 7 = 2 已经在表中，当前下标和表中下标组成答案。", "9 - 7 = 2 is in the map; pair the current index with the stored index."),
        array: cells([2, 7, 11, 15], [1], [0]),
        pointers: [{ index: 1, label: "i" }],
        hashRows: [{ key: "2", value: "0", state: "match" }],
        result: "[0, 1]",
      },
    ],
  };
}

function moveZeroesDemo(): AlgorithmVisualization {
  return {
    slug: "move-zeroes",
    topicId: "two-pointers",
    kind: "pointers",
    title: text("移动零：读写指针", "Move Zeroes: Read/Write Pointers"),
    subtitle: text("read 扫描原数组，write 指向下一个非零值应该放的位置。", "read scans the array; write marks where the next non-zero value belongs."),
    input: "nums = [0, 1, 0, 3, 12]",
    invariant: text("write 左侧始终是已经压实好的非零前缀。", "Everything left of write is the compacted non-zero prefix."),
    complexity: "O(n) time / O(1) space",
    steps: [
      {
        title: text("read 遇到 0", "read sees 0"),
        description: text("0 不写入前缀，read 继续前进。", "Zero is skipped; read advances."),
        array: cells([0, 1, 0, 3, 12], [0]),
        pointers: [{ index: 0, label: "read/write" }],
      },
      {
        title: text("写入 1", "Write 1"),
        description: text("把 1 写到 write=0，非零前缀长度变为 1。", "Write 1 at write=0; the non-zero prefix length becomes 1."),
        array: cells([1, 1, 0, 3, 12], [1], [0]),
        pointers: [{ index: 1, label: "read" }, { index: 0, label: "write" }],
      },
      {
        title: text("跳过第二个 0", "Skip the second 0"),
        description: text("read=2 是 0，write 不动。", "read=2 is zero, so write stays in place."),
        array: cells([1, 1, 0, 3, 12], [2], [0]),
        pointers: [{ index: 2, label: "read" }, { index: 1, label: "write" }],
      },
      {
        title: text("写入 3 和 12", "Write 3 and 12"),
        description: text("连续写入剩余非零值，前缀变成 [1,3,12]。", "Write the remaining non-zero values; the prefix becomes [1,3,12]."),
        array: cells([1, 3, 12, 3, 12], [4], [0, 1, 2]),
        pointers: [{ index: 4, label: "read" }, { index: 3, label: "write" }],
      },
      {
        title: text("填充尾部零", "Fill trailing zeroes"),
        description: text("write 之后的格子全部置 0。", "Set every slot after write to 0."),
        array: cells([1, 3, 12, 0, 0], [], [0, 1, 2, 3, 4]),
        pointers: [{ index: 3, label: "fill" }],
        result: "[1, 3, 12, 0, 0]",
      },
    ],
  };
}

function sortColorsDemo(): AlgorithmVisualization {
  return {
    slug: "sort-colors",
    topicId: "two-pointers",
    kind: "pointers",
    title: text("颜色分类：三路划分", "Sort Colors: Three-way Partition"),
    subtitle: text("low 左侧是 0，high 右侧是 2，mid 扫描未知区。", "Left of low are 0s, right of high are 2s, and mid scans the unknown region."),
    input: "nums = [2, 0, 2, 1, 1, 0]",
    invariant: text("[0, low) 全是 0，(high, n) 全是 2，mid 前的未知区已处理。", "[0, low) are all 0s, (high, n) are all 2s, and unknown items before mid are processed."),
    complexity: "O(n) time / O(1) space",
    steps: [
      {
        title: text("mid=0 遇到 2", "mid=0 sees 2"),
        description: text("2 应该去右侧，和 high=5 交换，high 左移。", "2 belongs on the right; swap with high=5 and move high left."),
        array: cells([0, 0, 2, 1, 1, 2], [0, 5], [5]),
        pointers: [{ index: 0, label: "low/mid" }, { index: 4, label: "high" }],
      },
      {
        title: text("mid=0 遇到 0", "mid=0 sees 0"),
        description: text("0 应该去左侧，和 low 交换后 low、mid 同时右移。", "0 belongs on the left; swap with low, then move low and mid right."),
        array: cells([0, 0, 2, 1, 1, 2], [0], [0, 5]),
        pointers: [{ index: 1, label: "low/mid" }, { index: 4, label: "high" }],
      },
      {
        title: text("mid=1 再遇到 0", "mid=1 sees another 0"),
        description: text("继续扩大左侧 0 区间。", "Grow the left 0-zone again."),
        array: cells([0, 0, 2, 1, 1, 2], [1], [0, 1, 5]),
        pointers: [{ index: 2, label: "low/mid" }, { index: 4, label: "high" }],
      },
      {
        title: text("mid=2 遇到 2", "mid=2 sees 2"),
        description: text("和 high=4 交换，右侧 2 区间扩大。", "Swap with high=4 and grow the right 2-zone."),
        array: cells([0, 0, 1, 1, 2, 2], [2, 4], [0, 1, 4, 5]),
        pointers: [{ index: 2, label: "low/mid" }, { index: 3, label: "high" }],
      },
      {
        title: text("处理 1 区间", "Process the 1-zone"),
        description: text("mid 指向 1 时只右移，直到 mid 越过 high。", "When mid points to 1, only move mid right until it passes high."),
        array: cells([0, 0, 1, 1, 2, 2], [], [0, 1, 2, 3, 4, 5]),
        pointers: [{ index: 4, label: "mid" }, { index: 3, label: "high" }],
        result: "[0, 0, 1, 1, 2, 2]",
      },
    ],
  };
}

function threeSumDemo(): AlgorithmVisualization {
  return {
    slug: "3sum",
    topicId: "two-pointers",
    kind: "pointers",
    title: text("三数之和：排序后双指针", "3Sum: Two Pointers after Sorting"),
    subtitle: text("固定一个数，在右侧区间用左右指针寻找互补和。", "Fix one value, then search the remaining range with left and right pointers."),
    input: "sorted nums = [-4, -1, -1, 0, 1, 2]",
    invariant: text("数组有序后，和太小就左指针右移，和太大就右指针左移。", "After sorting, move left right when the sum is too small and right left when too large."),
    complexity: "O(n^2) time / O(1) extra space",
    steps: [
      {
        title: text("固定 -1", "Fix -1"),
        description: text("跳过 -4 后，固定 i=1 的 -1，目标是在右侧找和为 1 的两数。", "After -4, fix -1 at i=1 and seek two values on the right that sum to 1."),
        array: cells([-4, -1, -1, 0, 1, 2], [1, 2, 5]),
        pointers: [{ index: 1, label: "i" }, { index: 2, label: "L" }, { index: 5, label: "R" }],
      },
      {
        title: text("找到 [-1,-1,2]", "Find [-1,-1,2]"),
        description: text("-1 + -1 + 2 = 0，记录答案并移动两侧指针。", "-1 + -1 + 2 = 0; record the triple and move both pointers."),
        array: cells([-4, -1, -1, 0, 1, 2], [1, 2, 5], [1, 2, 5]),
        pointers: [{ index: 1, label: "i" }, { index: 3, label: "L" }, { index: 4, label: "R" }],
        result: "[[-1, -1, 2]]",
      },
      {
        title: text("找到 [-1,0,1]", "Find [-1,0,1]"),
        description: text("-1 + 0 + 1 = 0，再记录一个三元组。", "-1 + 0 + 1 = 0; record another triple."),
        array: cells([-4, -1, -1, 0, 1, 2], [1, 3, 4], [1, 2, 3, 4, 5]),
        pointers: [{ index: 1, label: "i" }, { index: 3, label: "L" }, { index: 4, label: "R" }],
        result: "[[-1, -1, 2], [-1, 0, 1]]",
      },
    ],
  };
}

function longestSubstringDemo(): AlgorithmVisualization {
  return {
    slug: "longest-substring-without-repeating-characters",
    topicId: "sliding-window",
    kind: "window",
    title: text("无重复子串：可变窗口", "Longest Substring: Variable Window"),
    subtitle: text("右端扩张，遇到重复字符时左端跳过旧位置。", "Expand right; when a duplicate appears, move left past the old position."),
    input: 's = "abcabcbb"',
    invariant: text("窗口 [left, right] 内始终没有重复字符。", "The window [left, right] always contains no duplicate characters."),
    complexity: "O(n) time / O(min(n, charset)) space",
    steps: [
      {
        title: text("扩张到 a", "Expand to a"),
        description: text("窗口是 a，最长长度更新为 1。", "The window is a; best length becomes 1."),
        chars: cells(["a", "b", "c", "a", "b", "c", "b", "b"], [0]),
        window: { start: 0, end: 0 },
        pointers: [{ index: 0, label: "L/R" }],
        hashRows: [{ key: "a", value: "0", state: "active" }],
        result: "best = 1",
      },
      {
        title: text("扩张到 abc", "Expand to abc"),
        description: text("没有重复，窗口长度达到 3。", "No duplicates; the window reaches length 3."),
        chars: cells(["a", "b", "c", "a", "b", "c", "b", "b"], [2], [0, 1]),
        window: { start: 0, end: 2 },
        pointers: [{ index: 0, label: "L" }, { index: 2, label: "R" }],
        hashRows: [
          { key: "a", value: "0" },
          { key: "b", value: "1" },
          { key: "c", value: "2", state: "active" },
        ],
        result: "best = 3",
      },
      {
        title: text("遇到重复 a", "Duplicate a"),
        description: text("右端 a 上次在 0，left 跳到 1，窗口变成 bca。", "The right a was last seen at 0; left jumps to 1, making the window bca."),
        chars: cells(["a", "b", "c", "a", "b", "c", "b", "b"], [3], [1, 2]),
        window: { start: 1, end: 3 },
        pointers: [{ index: 1, label: "L" }, { index: 3, label: "R" }],
        hashRows: [
          { key: "a", value: "3", state: "match" },
          { key: "b", value: "1" },
          { key: "c", value: "2" },
        ],
        result: "best = 3",
      },
      {
        title: text("继续处理重复", "Continue through duplicates"),
        description: text("遇到 b、c 的旧位置时，left 继续向右保持窗口无重复。", "When b and c repeat, left keeps moving right to preserve uniqueness."),
        chars: cells(["a", "b", "c", "a", "b", "c", "b", "b"], [5], [3, 4]),
        window: { start: 3, end: 5 },
        pointers: [{ index: 3, label: "L" }, { index: 5, label: "R" }],
        hashRows: [
          { key: "a", value: "3" },
          { key: "b", value: "4" },
          { key: "c", value: "5", state: "active" },
        ],
        result: "best = 3",
      },
      {
        title: text("结束", "Finish"),
        description: text("最后两个 b 让 left 收缩，最长长度仍然是 3。", "The final two b characters shrink left; best remains 3."),
        chars: cells(["a", "b", "c", "a", "b", "c", "b", "b"], [7]),
        window: { start: 7, end: 7 },
        pointers: [{ index: 7, label: "L/R" }],
        result: "answer = 3",
      },
    ],
  };
}

function binarySearchDemo(): AlgorithmVisualization {
  return {
    slug: "search-insert-position",
    topicId: "binary-search",
    kind: "binary",
    title: text("搜索插入位置：左闭右开二分", "Search Insert Position: Half-open Binary Search"),
    subtitle: text("查找第一个大于等于 target 的位置。", "Find the first position whose value is at least target."),
    input: "nums = [1, 3, 5, 6], target = 2",
    invariant: text("答案始终在半开区间 [left, right) 内。", "The answer always stays inside the half-open range [left, right)."),
    complexity: "O(log n) time / O(1) space",
    steps: [
      {
        title: text("检查 mid=2", "Check mid=2"),
        description: text("nums[2] = 5 >= 2，答案在左半边，right = 2。", "nums[2] = 5 >= 2, so the answer is on the left; set right = 2."),
        array: cells([1, 3, 5, 6], [2]),
        pointers: [{ index: 0, label: "L" }, { index: 2, label: "M" }, { index: 4, label: "R" }],
      },
      {
        title: text("检查 mid=1", "Check mid=1"),
        description: text("nums[1] = 3 >= 2，继续收缩右边界。", "nums[1] = 3 >= 2, so keep shrinking the right boundary."),
        array: cells([1, 3, 5, 6], [1], [2, 3]),
        pointers: [{ index: 0, label: "L" }, { index: 1, label: "M/R" }],
      },
      {
        title: text("检查 mid=0", "Check mid=0"),
        description: text("nums[0] = 1 < 2，答案在右侧，left = 1。", "nums[0] = 1 < 2, so the answer is on the right; set left = 1."),
        array: cells([1, 3, 5, 6], [0], [2, 3]),
        pointers: [{ index: 0, label: "M" }, { index: 1, label: "R" }],
      },
      {
        title: text("区间为空", "Range is empty"),
        description: text("left == right == 1，插入位置就是 1。", "left == right == 1, so the insert position is 1."),
        array: cells([1, 3, 5, 6], [], [0, 1, 2, 3]),
        pointers: [{ index: 1, label: "L/R" }],
        result: "answer = 1",
      },
    ],
  };
}

function rottingOrangesDemo(): AlgorithmVisualization {
  const base = [
    ["2", "1", "1"],
    ["1", "1", "0"],
    ["0", "1", "1"],
  ];
  const makeGrid = (rotted: string[], fresh: string[] = [], blocked: string[] = ["1,2", "2,0"]) => {
    const rottenSet = new Set(rotted);
    const freshSet = new Set(fresh);
    const blockedSet = new Set(blocked);
    return base.map((row, rowIndex) => row.map((value, colIndex) => {
      const key = `${rowIndex},${colIndex}`;
      return {
        value: rottenSet.has(key) ? "2" : value,
        state: freshSet.has(key) ? "active" : rottenSet.has(key) ? "done" : blockedSet.has(key) ? "blocked" : undefined,
      } as VisualCell;
    }));
  };
  return {
    slug: "rotting-oranges",
    topicId: "graph-search",
    kind: "grid",
    title: text("腐烂的橘子：多源 BFS", "Rotting Oranges: Multi-source BFS"),
    subtitle: text("所有初始腐烂橘子同时作为第 0 层队列。", "All initially rotten oranges form the level-0 queue together."),
    input: "grid = [[2,1,1],[1,1,0],[0,1,1]]",
    invariant: text("队列中的格子代表下一分钟会向外扩散的腐烂源。", "Cells in the queue are rotten sources that spread in the next minute."),
    complexity: "O(mn) time / O(mn) space",
    steps: [
      {
        title: text("第 0 分钟", "Minute 0"),
        description: text("从所有腐烂橘子入队开始。", "Start by enqueueing every rotten orange."),
        grid: makeGrid(["0,0"], ["0,0"]),
        queue: ["(0,0)"],
      },
      {
        title: text("第 1 分钟", "Minute 1"),
        description: text("(0,0) 让右侧和下方变腐烂。", "(0,0) rots its right and lower neighbors."),
        grid: makeGrid(["0,0", "0,1", "1,0"], ["0,1", "1,0"]),
        queue: ["(0,1)", "(1,0)"],
      },
      {
        title: text("第 2 分钟", "Minute 2"),
        description: text("新腐烂的橘子继续扩散到 (0,2) 和 (1,1)。", "The newly rotten oranges spread to (0,2) and (1,1)."),
        grid: makeGrid(["0,0", "0,1", "1,0", "0,2", "1,1"], ["0,2", "1,1"]),
        queue: ["(0,2)", "(1,1)"],
      },
      {
        title: text("第 3 分钟", "Minute 3"),
        description: text("(1,1) 向下腐烂 (2,1)。", "(1,1) rots (2,1) below it."),
        grid: makeGrid(["0,0", "0,1", "1,0", "0,2", "1,1", "2,1"], ["2,1"]),
        queue: ["(2,1)"],
      },
      {
        title: text("第 4 分钟", "Minute 4"),
        description: text("最后一个新鲜橘子 (2,2) 被腐烂。", "The final fresh orange (2,2) becomes rotten."),
        grid: makeGrid(["0,0", "0,1", "1,0", "0,2", "1,1", "2,1", "2,2"], ["2,2"]),
        queue: ["(2,2)"],
        result: "minutes = 4",
      },
    ],
  };
}

function minimumPathSumDemo(): AlgorithmVisualization {
  return {
    slug: "minimum-path-sum",
    topicId: "dynamic-programming",
    kind: "dp",
    title: text("最小路径和：二维 DP", "Minimum Path Sum: 2D DP"),
    subtitle: text("每个格子只依赖上方和左方的最优结果。", "Each cell depends only on the best result from above and left."),
    input: "grid = [[1,3,1],[1,5,1],[4,2,1]]",
    invariant: text("dp[r][c] 是走到 (r,c) 的最小路径和。", "dp[r][c] is the minimum sum needed to reach (r,c)."),
    complexity: "O(mn) time / O(mn) space",
    steps: [
      {
        title: text("起点", "Start"),
        description: text("起点只能来自自己，dp[0][0] = 1。", "The start comes from itself: dp[0][0] = 1."),
        grid: [[{ value: "1", state: "active" }, { value: "3" }, { value: "1" }], [{ value: "1" }, { value: "5" }, { value: "1" }], [{ value: "4" }, { value: "2" }, { value: "1" }]],
        dp: [[1, null, null], [null, null, null], [null, null, null]],
        activeCell: { row: 0, col: 0 },
      },
      {
        title: text("填第一行和第一列", "Fill first row and column"),
        description: text("边界只能从一个方向走来。", "Boundary cells can only come from one direction."),
        dp: [[1, 4, 5], [2, null, null], [6, null, null]],
        activeCell: { row: 2, col: 0 },
      },
      {
        title: text("计算中间格", "Compute the middle"),
        description: text("dp[1][1] = min(4, 2) + 5 = 7。", "dp[1][1] = min(4, 2) + 5 = 7."),
        dp: [[1, 4, 5], [2, 7, null], [6, null, null]],
        activeCell: { row: 1, col: 1 },
      },
      {
        title: text("继续填表", "Continue filling"),
        description: text("每个格子都从上方和左方选更小的前驱。", "Each cell chooses the cheaper predecessor from above or left."),
        dp: [[1, 4, 5], [2, 7, 6], [6, 8, null]],
        activeCell: { row: 2, col: 1 },
      },
      {
        title: text("得到右下角", "Reach bottom-right"),
        description: text("dp[2][2] = min(6, 8) + 1 = 7。", "dp[2][2] = min(6, 8) + 1 = 7."),
        dp: [[1, 4, 5], [2, 7, 6], [6, 8, 7]],
        activeCell: { row: 2, col: 2 },
        result: "answer = 7",
      },
    ],
  };
}

function dailyTemperaturesDemo(): AlgorithmVisualization {
  return {
    slug: "daily-temperatures",
    topicId: "monotonic-stack",
    kind: "stack",
    title: text("每日温度：单调栈", "Daily Temperatures: Monotonic Stack"),
    subtitle: text("栈中保存还没等到更高温度的日期。", "The stack stores days still waiting for a warmer temperature."),
    input: "temperatures = [73, 74, 75, 71, 69, 72, 76, 73]",
    invariant: text("栈内温度从底到顶单调递减。", "Temperatures in the stack decrease from bottom to top."),
    complexity: "O(n) time / O(n) space",
    steps: [
      {
        title: text("第 0 天入栈", "Push day 0"),
        description: text("73 还没有遇到更高温，入栈等待。", "73 has not seen a warmer future day, so push it."),
        array: cells([73, 74, 75, 71, 69, 72, 76, 73], [0]),
        stack: [{ index: 0, value: "73", state: "active" }],
      },
      {
        title: text("第 1 天弹出第 0 天", "Day 1 pops day 0"),
        description: text("74 > 73，第 0 天等待 1 天。", "74 > 73, so day 0 waits 1 day."),
        array: cells([73, 74, 75, 71, 69, 72, 76, 73], [1], [0]),
        stack: [{ index: 1, value: "74", state: "active" }],
        result: "ans[0] = 1",
      },
      {
        title: text("低温连续入栈", "Cooler days stack up"),
        description: text("71、69 都不能解决 75，只能继续压栈。", "71 and 69 cannot resolve 75, so they stack up."),
        array: cells([73, 74, 75, 71, 69, 72, 76, 73], [4], [0, 1]),
        stack: [
          { index: 2, value: "75" },
          { index: 3, value: "71" },
          { index: 4, value: "69", state: "active" },
        ],
      },
      {
        title: text("72 解决较低温", "72 resolves cooler days"),
        description: text("72 依次弹出 69 和 71，但还不能弹出 75。", "72 pops 69 and 71, but cannot pop 75."),
        array: cells([73, 74, 75, 71, 69, 72, 76, 73], [5], [0, 1, 3, 4]),
        stack: [
          { index: 2, value: "75" },
          { index: 5, value: "72", state: "active" },
        ],
        result: "ans[4] = 1, ans[3] = 2",
      },
      {
        title: text("76 清空未解决高点", "76 clears unresolved highs"),
        description: text("76 比 72 和 75 都高，连续弹栈并结算等待天数。", "76 is warmer than 72 and 75, so pop both and settle their waits."),
        array: cells([73, 74, 75, 71, 69, 72, 76, 73], [6], [0, 1, 2, 3, 4, 5]),
        stack: [{ index: 6, value: "76", state: "active" }],
        result: "partial answer = [1,1,4,2,1,1,0,0]",
      },
    ],
  };
}

const DEMO_FACTORIES: Record<string, () => AlgorithmVisualization> = {
  "two-sum": twoSumDemo,
  "move-zeroes": moveZeroesDemo,
  "sort-colors": sortColorsDemo,
  "3sum": threeSumDemo,
  "longest-substring-without-repeating-characters": longestSubstringDemo,
  "search-insert-position": binarySearchDemo,
  "rotting-oranges": rottingOrangesDemo,
  "minimum-path-sum": minimumPathSumDemo,
  "daily-temperatures": dailyTemperaturesDemo,
};

type TemplateKey =
  | "hash"
  | "prefix"
  | "two-pointers"
  | "linked-list"
  | "window"
  | "binary"
  | "matrix"
  | "stack"
  | "monotonic"
  | "tree"
  | "graph"
  | "topological"
  | "backtracking"
  | "dp-linear"
  | "dp-grid"
  | "dp-string"
  | "greedy"
  | "heap"
  | "sorting"
  | "bit"
  | "design"
  | "ai-logistic"
  | "ai-knn"
  | "ai-kmeans"
  | "ai-attention"
  | "ai-softmax"
  | "scan";

const TOPIC_BY_TEMPLATE: Record<TemplateKey, string> = {
  hash: "hashing",
  prefix: "prefix-sum",
  "two-pointers": "two-pointers",
  "linked-list": "linked-list-pointers",
  window: "sliding-window",
  binary: "binary-search",
  matrix: "graph-search",
  stack: "stack",
  monotonic: "monotonic-stack",
  tree: "tree-traversal",
  graph: "graph-search",
  topological: "topological-sort",
  backtracking: "backtracking",
  "dp-linear": "dynamic-programming",
  "dp-grid": "dynamic-programming",
  "dp-string": "dynamic-programming",
  greedy: "greedy",
  heap: "heap",
  sorting: "arrays",
  bit: "arrays",
  design: "arrays",
  "ai-logistic": "ai-basics",
  "ai-knn": "ai-basics",
  "ai-kmeans": "ai-basics",
  "ai-attention": "ai-basics",
  "ai-softmax": "ai-basics",
  scan: "arrays",
};

function problemTitle(problem: VisualProblem): string {
  return problem.title?.trim() || problem.slug;
}

function sampleInput(problem: VisualProblem, fallback: string): string {
  return problem.sample_testcases?.[0]?.input?.trim() || fallback;
}

function hasTag(problem: VisualProblem, tag: string): boolean {
  const target = tag.toLowerCase();
  return problem.tags.some((item) => item.toLowerCase() === target);
}

function hasAnyTag(problem: VisualProblem, tags: string[]): boolean {
  return tags.some((tag) => hasTag(problem, tag));
}

function templateTitle(problem: VisualProblem, templateName: LocalizedString): LocalizedString {
  const title = problemTitle(problem);
  return {
    zh: `${title}：${templateName.zh}`,
    en: `${title}: ${templateName.en ?? templateName.zh}`,
  };
}

function makeTemplate(
  problem: VisualProblem,
  templateKey: TemplateKey,
  kind: AlgorithmVisualKind,
  templateName: LocalizedString,
  subtitle: LocalizedString,
  invariant: LocalizedString,
  complexity: string,
  steps: AlgorithmVisualStep[],
  fallbackInput: string,
): AlgorithmVisualization {
  return {
    slug: problem.slug,
    topicId: TOPIC_BY_TEMPLATE[templateKey],
    kind,
    source: "template",
    fitLabel: text("通用模板", "General template"),
    templateName,
    title: templateTitle(problem, templateName),
    subtitle,
    input: sampleInput(problem, fallbackInput),
    invariant,
    complexity,
    steps,
  };
}

function makeCurated(
  problem: VisualProblem,
  topicId: string,
  kind: AlgorithmVisualKind,
  templateName: LocalizedString,
  subtitle: LocalizedString,
  invariant: LocalizedString,
  complexity: string,
  steps: AlgorithmVisualStep[],
  fallbackInput: string,
): AlgorithmVisualization {
  return {
    slug: problem.slug,
    topicId,
    kind,
    source: "curated",
    fitLabel: text("题目定制", "Problem-specific"),
    templateName,
    title: templateTitle(problem, templateName),
    subtitle,
    input: sampleInput(problem, fallbackInput),
    invariant,
    complexity,
    steps,
  };
}

function hashTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "hash",
    "hash",
    text("哈希建模", "Hash Modeling"),
    text("把题目中的查找、分组或计数目标变成键值表。", "Turn lookup, grouping, or counting into key-value state."),
    text("每读一个元素，先明确键是什么、值记录什么，以及何时更新答案。", "For each item, define the key, stored value, and when the answer updates."),
    "usually O(n) time / O(n) space",
    [
      {
        title: text("定义哈希键", "Define the key"),
        description: text("先从题意抽出可比较的键：值本身、排序后的字符串、前缀状态或计数签名。", "Extract the comparable key: raw value, sorted word, prefix state, or a count signature."),
        array: cells(["eat", "tea", "tan", "ate"], [0]),
        hashRows: [{ key: "aet", value: "[eat]", state: "active" }],
      },
      {
        title: text("扫描并更新状态", "Scan and update state"),
        description: text("当前元素命中已有键时，直接合并、计数或产生候选答案。", "When the current item hits an existing key, merge, count, or emit a candidate answer."),
        array: cells(["eat", "tea", "tan", "ate"], [1], [0]),
        hashRows: [{ key: "aet", value: "[eat, tea]", state: "match" }, { key: "ant", value: "[tan]" }],
      },
      {
        title: text("输出哈希表承载的答案", "Read answer from the map"),
        description: text("最后答案通常就是哈希表的分组、最长计数或累计结果。", "The final answer is often the grouped buckets, best count, or accumulated total."),
        hashRows: [{ key: "aet", value: "group", state: "match" }, { key: "ant", value: "group" }],
        result: "answer state from map",
      },
    ],
    '["eat","tea","tan","ate"]',
  );
}

function prefixTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "prefix",
    "hash",
    text("前缀状态 + 哈希", "Prefix State + Hash"),
    text("把区间问题改写成当前前缀和历史前缀的关系。", "Rewrite range questions as a relation between current and historical prefixes."),
    text("扫描到 i 时，只需要查询能和当前前缀配对的历史状态。", "At i, query the historical state that pairs with the current prefix."),
    "O(n) time / O(n) space",
    [
      {
        title: text("初始化空前缀", "Initialize empty prefix"),
        description: text("空前缀计数为 1，避免漏掉从下标 0 开始的区间。", "Count the empty prefix once so ranges starting at index 0 are not missed."),
        array: cells([1, 1, 1], [0]),
        hashRows: [{ key: "prefix=0", value: "1", state: "active" }],
      },
      {
        title: text("累加当前前缀", "Accumulate current prefix"),
        description: text("当前 prefix=2 时，查询 prefix-k=0，找到一个满足条件的区间。", "When prefix=2, query prefix-k=0 and find one valid subarray."),
        array: cells([1, 1, 1], [1], [0]),
        hashRows: [{ key: "prefix=0", value: "1", state: "match" }, { key: "prefix=1", value: "1" }],
        result: "count += 1",
      },
      {
        title: text("写回当前前缀", "Store current prefix"),
        description: text("查询结束后再写回当前前缀，保证区间非空且不会和自己配对。", "Store the current prefix after querying so ranges are non-empty and do not pair with themselves."),
        array: cells([1, 1, 1], [2], [0, 1]),
        hashRows: [{ key: "prefix=1", value: "1" }, { key: "prefix=2", value: "1", state: "active" }],
      },
    ],
    "[1,1,1]\n2",
  );
}

function twoPointerTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "two-pointers",
    "pointers",
    text("双指针不变量", "Two-pointer Invariant"),
    text("两个位置分别表达边界、候选区间或快慢速度。", "Two positions encode boundaries, a candidate interval, or different speeds."),
    text("每次移动都必须排除一批不可能答案，或扩大已经确定的区域。", "Every move must discard impossible answers or grow a confirmed region."),
    "usually O(n) time / O(1) space",
    [
      {
        title: text("建立左右边界", "Set both boundaries"),
        description: text("先说明 left/right 或 slow/fast 各自代表什么，而不是只说“移动指针”。", "State what left/right or slow/fast means before moving them."),
        array: cells([1, 8, 6, 2, 5, 4, 8, 3, 7], [0, 8]),
        pointers: [{ index: 0, label: "L" }, { index: 8, label: "R" }],
      },
      {
        title: text("用条件排除一侧", "Discard one side"),
        description: text("根据短板、大小关系或重复情况移动一侧，答案不会因为这次排除而丢失。", "Move one side based on the limiting value, order, or duplicate state without losing the optimum."),
        array: cells([1, 8, 6, 2, 5, 4, 8, 3, 7], [1, 8], [0]),
        pointers: [{ index: 1, label: "L" }, { index: 8, label: "R" }],
        result: "best / boundary updated",
      },
      {
        title: text("直到区间闭合", "Converge"),
        description: text("循环结束时，未被排除的候选已经全部检查或被不变量证明无效。", "At the end, every remaining candidate has been checked or ruled out by the invariant."),
        array: cells([1, 8, 6, 2, 5, 4, 8, 3, 7], [], [0, 1, 2, 3, 4, 5, 6, 7, 8]),
      },
    ],
    "[1,8,6,2,5,4,8,3,7]",
  );
}

function linkedListTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "linked-list",
    "pointers",
    text("链表指针重连", "Linked-list Pointer Rewiring"),
    text("把节点引用、dummy、prev/current/fast/slow 的职责画清楚。", "Make node references, dummy, prev/current, and fast/slow roles explicit."),
    text("改变 next 前先保存后继；dummy 通常负责稳定头节点边界。", "Save next before rewriting links; dummy nodes stabilize head-edge cases."),
    "usually O(n) time / O(1) space",
    [
      {
        title: text("放置哨兵和当前指针", "Place sentinel and current pointers"),
        description: text("dummy 处理头节点变化，cur 指向正在处理的节点。", "dummy handles head changes; cur points to the node being processed."),
        array: cells(["dummy", "1", "2", "3", "4"], [1]),
        pointers: [{ index: 0, label: "prev" }, { index: 1, label: "cur" }],
      },
      {
        title: text("先保存 next", "Save next first"),
        description: text("删除、反转或交换节点前，先保存 cur.next，避免链表断开后丢失后半段。", "Before delete, reverse, or swap, save cur.next so the remaining list is not lost."),
        array: cells(["dummy", "1", "2", "3", "4"], [1, 2], [0]),
        pointers: [{ index: 1, label: "cur" }, { index: 2, label: "next" }],
      },
      {
        title: text("重连并推进", "Rewire and advance"),
        description: text("完成一小段局部重连后，再整体推进 prev/cur 或 slow/fast。", "After one local rewiring, advance prev/cur or slow/fast together."),
        array: cells(["dummy", "2", "1", "3", "4"], [2], [0, 1]),
        pointers: [{ index: 2, label: "prev" }, { index: 3, label: "cur" }],
        result: "local links stable",
      },
    ],
    "[1,2,3,4]",
  );
}

function windowTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "window",
    "window",
    text("滑动窗口约束", "Sliding-window Constraint"),
    text("右端纳入新元素，左端负责恢复窗口条件。", "The right edge admits new items; the left edge restores the constraint."),
    text("窗口状态只描述 [left, right]，答案在满足约束的时机更新。", "Window state describes [left, right], and the answer updates when the constraint is satisfied."),
    "usually O(n) time / O(charset or k) space",
    [
      {
        title: text("右端扩张", "Expand right"),
        description: text("把新字符或新元素加入计数表，窗口变大。", "Add the new character or element to the count table and grow the window."),
        chars: cells(["A", "D", "O", "B", "E", "C"], [0]),
        window: { start: 0, end: 0 },
        hashRows: [{ key: "A", value: "1", state: "active" }],
      },
      {
        title: text("检查约束", "Check constraint"),
        description: text("固定窗口检查长度，可变窗口检查是否覆盖、是否重复或是否超限。", "Fixed windows check length; variable windows check coverage, duplicates, or limits."),
        chars: cells(["A", "D", "O", "B", "E", "C"], [5], [0, 3, 5]),
        window: { start: 0, end: 5 },
        pointers: [{ index: 0, label: "L" }, { index: 5, label: "R" }],
        result: "constraint satisfied",
      },
      {
        title: text("左端收缩", "Shrink left"),
        description: text("在仍满足条件时收缩左边界，或在违规时收缩到恢复合法。", "Shrink left while valid, or shrink until the violation is repaired."),
        chars: cells(["A", "D", "O", "B", "E", "C"], [1, 5], [3, 5]),
        window: { start: 1, end: 5 },
        pointers: [{ index: 1, label: "L" }, { index: 5, label: "R" }],
      },
    ],
    's = "ADOBECODEBANC"',
  );
}

function binaryTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "binary",
    "binary",
    text("二分边界", "Binary-search Boundary"),
    text("在有序数组或单调答案空间里反复保留一半。", "Keep half of a sorted array or monotonic answer space each step."),
    text("循环条件必须和区间定义一致；mid 判断只负责保留哪一侧。", "The loop condition must match the interval definition; mid only decides which side remains."),
    "O(log n) time / O(1) space",
    [
      {
        title: text("定义搜索区间", "Define the search interval"),
        description: text("先决定是闭区间 [l,r] 还是半开区间 [l,r)，并写出答案一定在其中。", "Choose closed [l,r] or half-open [l,r), and state that the answer is inside it."),
        array: cells([1, 3, 5, 7, 9], [0, 4]),
        pointers: [{ index: 0, label: "L" }, { index: 4, label: "R" }],
      },
      {
        title: text("检查 mid", "Check mid"),
        description: text("用 nums[mid] 或可行性函数判断保留左半还是右半。", "Use nums[mid] or a feasibility predicate to keep the left or right half."),
        array: cells([1, 3, 5, 7, 9], [2], [4]),
        pointers: [{ index: 0, label: "L" }, { index: 2, label: "M" }, { index: 3, label: "R" }],
      },
      {
        title: text("收敛到边界", "Converge to boundary"),
        description: text("循环结束时，left/right 的含义直接给出答案或插入位置。", "When the loop ends, the meaning of left/right directly gives the answer."),
        array: cells([1, 3, 5, 7, 9], [3], [0, 1, 2, 4]),
        pointers: [{ index: 3, label: "answer" }],
      },
    ],
    "[1,3,5,7,9]\ntarget",
  );
}

function matrixTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "matrix",
    "grid",
    text("矩阵边界/坐标", "Matrix Coordinates"),
    text("把二维坐标、方向和边界收缩拆开维护。", "Track coordinates, direction, and shrinking boundaries separately."),
    text("每个格子的状态来自它的坐标关系：行、列、方向或邻居。", "Each cell state follows from row, column, direction, or neighbor relation."),
    "usually O(mn) time",
    [
      {
        title: text("定位关键格子", "Locate key cells"),
        description: text("先标记零点、起点、边界或当前方向入口。", "Mark zero cells, starts, boundaries, or the current direction entry first."),
        grid: [
          [{ value: "1" }, { value: "1" }, { value: "1" }],
          [{ value: "1" }, { value: "0", state: "active" }, { value: "1" }],
          [{ value: "1" }, { value: "1" }, { value: "1" }],
        ],
      },
      {
        title: text("传播到行列或邻居", "Propagate by rows, columns, or neighbors"),
        description: text("矩阵题的动作通常是沿行列传播、按方向遍历，或访问四邻域。", "Matrix actions usually propagate by row/column, walk directions, or visit four-neighbors."),
        grid: [
          [{ value: "1" }, { value: "0", state: "done" }, { value: "1" }],
          [{ value: "0", state: "done" }, { value: "0", state: "active" }, { value: "0", state: "done" }],
          [{ value: "1" }, { value: "0", state: "done" }, { value: "1" }],
        ],
        queue: ["row 1", "col 1"],
      },
      {
        title: text("写回结果", "Write back result"),
        description: text("最后再统一写回，避免中途修改污染后续判断。", "Write back at the end when needed so intermediate mutations do not pollute later checks."),
        result: "matrix state finalized",
      },
    ],
    "[[1,1,1],[1,0,1],[1,1,1]]",
  );
}

function stackTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "stack",
    "stack",
    text("栈处理未决状态", "Stack for Unresolved State"),
    text("后进先出结构适合括号、嵌套字符串、递归状态和待匹配对象。", "LIFO state works for brackets, nested strings, recursion state, and pending matches."),
    text("栈里只放还没确定归宿的对象；遇到匹配或结算条件就弹出。", "Only unresolved items stay on the stack; matching or resolving conditions pop them."),
    "usually O(n) time / O(n) space",
    [
      {
        title: text("读入并压栈", "Read and push"),
        description: text("遇到左括号、待解码片段或未解决索引时入栈。", "Push opening brackets, nested fragments, or unresolved indexes."),
        chars: cells(["(", "[", "]", ")"], [0]),
        stack: [{ index: 0, value: ")", state: "active" }],
      },
      {
        title: text("遇到结算条件", "Resolve on condition"),
        description: text("当前字符与栈顶匹配时弹出；不匹配则立即判失败或进入修正逻辑。", "If the current character matches the top, pop it; otherwise fail or repair."),
        chars: cells(["(", "[", "]", ")"], [2], [1]),
        stack: [{ index: 0, value: ")" }],
        result: "top matched",
      },
      {
        title: text("结束时检查栈", "Check the stack at the end"),
        description: text("栈为空通常表示所有未决状态都被正确结算。", "An empty stack usually means all pending state has resolved correctly."),
        stack: [],
        result: "valid if empty",
      },
    ],
    "()[]{}",
  );
}

function monotonicTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "monotonic",
    "stack",
    text("单调结构结算边界", "Monotonic Structure Resolves Boundaries"),
    text("维护单调候选集合，新元素破坏单调性时弹出并结算答案。", "Maintain monotonic candidates; a new item that breaks order pops and resolves answers."),
    text("栈/队列里的下标都还没有找到右侧更优边界。", "Indexes in the stack/queue have not yet found their better right boundary."),
    "O(n) time / O(n) space",
    [
      {
        title: text("保持单调候选", "Keep monotonic candidates"),
        description: text("较弱但还未被右侧元素击败的候选留在结构中。", "Weaker but unresolved candidates stay in the structure."),
        array: cells([73, 74, 75, 71, 69], [4]),
        stack: [{ index: 2, value: "75" }, { index: 3, value: "71" }, { index: 4, value: "69", state: "active" }],
      },
      {
        title: text("新元素触发弹出", "New item triggers pops"),
        description: text("当 72 到来时，69 和 71 找到右侧更高温，依次弹栈。", "When 72 arrives, 69 and 71 find a warmer right boundary and pop."),
        array: cells([73, 74, 75, 71, 69, 72], [5], [3, 4]),
        stack: [{ index: 2, value: "75" }, { index: 5, value: "72", state: "active" }],
        result: "answers settled for popped indexes",
      },
      {
        title: text("剩余候选继续等待", "Remaining candidates keep waiting"),
        description: text("没有被弹出的元素仍然保持单调性，等待未来更强元素。", "Items not popped still satisfy monotonic order and wait for a stronger future item."),
        stack: [{ index: 2, value: "75" }, { index: 5, value: "72" }],
      },
    ],
    "[73,74,75,71,69,72]",
  );
}

function treeTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "tree",
    "tree",
    text("树遍历返回值", "Tree Traversal Return Value"),
    text("先定义每个节点返回给父节点什么，再决定是否维护全局答案。", "Define what each node returns to its parent, then decide whether a global answer is updated."),
    text("DFS 的递归栈保存路径，BFS 的队列保存下一层节点。", "DFS keeps a path on the call stack; BFS queues the next level."),
    "usually O(n) time / O(height or width) space",
    [
      {
        title: text("从根节点开始", "Start at the root"),
        description: text("根节点负责收集左右子树结果，或作为层序遍历第 0 层。", "The root collects left/right subtree results or forms BFS level 0."),
        grid: [[{ value: "3", state: "active" }], [{ value: "9" }, { value: "20" }], [{ value: "-" }, { value: "-" }, { value: "15" }, { value: "7" }]],
        queue: ["3"],
      },
      {
        title: text("处理子树", "Process children"),
        description: text("每个子树返回高度、是否合法、最大贡献或路径信息。", "Each subtree returns height, validity, max contribution, or path information."),
        grid: [[{ value: "3" }], [{ value: "9", state: "done" }, { value: "20", state: "active" }], [{ value: "-" }, { value: "-" }, { value: "15" }, { value: "7" }]],
        result: "left result, right result",
      },
      {
        title: text("向父节点汇总", "Aggregate upward"),
        description: text("节点用子结果更新自己的返回值，也可能顺手更新全局答案。", "The node computes its return value from children and may update a global answer."),
        result: "return value + optional global answer",
      },
    ],
    "[3,9,20,null,null,15,7]",
  );
}

function graphTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "graph",
    "graph",
    text("图/网格搜索", "Graph or Grid Search"),
    text("每一步只看一个当前状态、它的邻居、以及前沿队列/栈。", "Each step focuses on one current state, its neighbors, and the frontier queue/stack."),
    text("visited 在入队/入栈时标记，避免同一状态重复进入前沿。", "Mark visited on enqueue/push so the same state does not enter the frontier twice."),
    "usually O(V + E) time",
    [
      {
        title: text("建立前沿", "Create the frontier"),
        description: text("把起点放进队列，并立即标记 visited。这样后面邻居再指回起点时不会重复入队。", "Put the start in the queue and mark it visited immediately, so later edges back to it do not enqueue it again."),
        operation: text("queue.push(A); visited.add(A)", "queue.push(A); visited.add(A)"),
        decision: text("BFS 的队列表示下一批要处理的状态。", "The BFS queue stores the next states to process."),
        delta: text("frontier=[A]，visited={A}。", "frontier=[A], visited={A}."),
        grid: [[{ value: "1", state: "active" }, { value: "1" }, { value: "0" }], [{ value: "0" }, { value: "1" }, { value: "1" }]],
        graph: {
          nodes: [{ id: "A", state: "active" }, { id: "B" }, { id: "C" }, { id: "D" }],
          edges: [{ from: "A", to: "B" }, { from: "A", to: "C" }, { from: "B", to: "D" }, { from: "C", to: "D" }],
          frontier: ["A"],
        },
        queue: ["(0,0)"],
      },
      {
        title: text("访问邻居", "Visit neighbors"),
        description: text("弹出当前状态 A，只把合法且未访问的邻居加入队列。", "Pop current state A and enqueue only valid unvisited neighbors."),
        operation: text("pop A; inspect neighbors", "pop A; inspect neighbors"),
        decision: text("已访问、越界、障碍或非法状态都跳过。", "Skip visited, out-of-range, blocked, or illegal states."),
        delta: text("B、C 成为下一层候选。", "B and C become next-layer candidates."),
        grid: [[{ value: "1", state: "done" }, { value: "1", state: "active" }, { value: "0" }], [{ value: "0" }, { value: "1" }, { value: "1" }]],
        graph: {
          nodes: [{ id: "A", state: "done" }, { id: "B", state: "active" }, { id: "C", state: "active" }, { id: "D" }],
          edges: [{ from: "A", to: "B", state: "done" }, { from: "A", to: "C", state: "done" }, { from: "B", to: "D" }, { from: "C", to: "D" }],
          frontier: ["B", "C"],
        },
        queue: ["(0,1)", "(1,1)"],
      },
      {
        title: text("完成连通块/层数", "Finish component or level"),
        description: text("队列按层推进时，第一次到达目标就是最短距离；DFS 则可以完整吃掉一个连通块。", "With level-order BFS, the first target hit is shortest; DFS can instead consume a whole component."),
        operation: text("repeat until frontier empty or target found", "repeat until frontier empty or target found"),
        decision: text("前沿为空表示从起点能到达的状态已经全部处理。", "An empty frontier means every state reachable from the start has been processed."),
        delta: text("visited 区域或最短层数成为答案。", "The visited region or shortest layer becomes the answer."),
        graph: {
          nodes: [{ id: "A", state: "done" }, { id: "B", state: "done" }, { id: "C", state: "done" }, { id: "D", state: "done" }],
          edges: [{ from: "A", to: "B", state: "done" }, { from: "A", to: "C", state: "done" }, { from: "B", to: "D", state: "done" }, { from: "C", to: "D", state: "done" }],
        },
        result: "visited region / shortest layer",
      },
    ],
    "[[1,1,0],[0,1,1]]",
  );
}

function topologicalTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "topological",
    "topological",
    text("拓扑排序入度", "Topological Sort by Indegree"),
    text("把依赖画成有向边；每次只处理入度为 0 的节点。", "Draw dependencies as directed edges; process only zero-indegree nodes."),
    text("队列里永远只放“所有前置条件都已满足”的节点。", "The queue only contains nodes whose prerequisites are all satisfied."),
    "O(V + E) time / O(V + E) space",
    [
      {
        title: text("把约束改写成边", "Turn constraints into edges"),
        description: text("如果 A 必须先于 B，就画 A -> B，并让 B 的入度加 1。", "If A must come before B, draw A -> B and increase B's indegree by 1."),
        operation: text("add A -> B", "add A -> B"),
        decision: text("有向边表示“先做左边，才能做右边”。", "The directed edge means the left node must happen before the right node."),
        delta: text("B 的入度记录它还差几个前置条件。", "B's indegree records how many prerequisites remain."),
        topo: {
          nodes: [
            { id: "A", indegree: "0", state: "active" },
            { id: "B", indegree: "1", state: "candidate" },
            { id: "C", indegree: "1" },
          ],
          edges: [{ from: "A", to: "B", state: "active" }, { from: "B", to: "C" }],
          queue: [],
          order: [],
        },
      },
      {
        title: text("入度为 0 才能入队", "Only zero indegree enters the queue"),
        description: text("A 没有未完成前置条件，可以先处理；B、C 还要等待。", "A has no remaining prerequisites, so it can be processed first; B and C must wait."),
        operation: text("queue = nodes with indegree 0", "queue = nodes with indegree 0"),
        decision: text("入度不为 0 的节点不能提前输出。", "A non-zero-indegree node cannot be emitted early."),
        delta: text("队列变成 [A]。", "The queue becomes [A]."),
        topo: {
          nodes: [
            { id: "A", indegree: "0", state: "active" },
            { id: "B", indegree: "1" },
            { id: "C", indegree: "1" },
          ],
          edges: [{ from: "A", to: "B" }, { from: "B", to: "C" }],
          queue: ["A"],
          order: [],
        },
      },
      {
        title: text("弹出 A，释放 B", "Pop A and release B"),
        description: text("A 已输出后，A -> B 这条前置条件被满足，B 的入度从 1 降到 0。", "After A is emitted, the prerequisite A -> B is satisfied, so B's indegree drops from 1 to 0."),
        operation: text("pop A; indegree[B]--", "pop A; indegree[B]--"),
        decision: text("B 的入度变成 0，因此现在可以入队。", "B's indegree becomes 0, so it may enter the queue now."),
        delta: text("order=[A]，queue=[B]。", "order=[A], queue=[B]."),
        topo: {
          nodes: [
            { id: "A", indegree: "0", state: "done" },
            { id: "B", indegree: "0", state: "active" },
            { id: "C", indegree: "1" },
          ],
          edges: [{ from: "A", to: "B", state: "done" }, { from: "B", to: "C" }],
          current: "A",
          released: [{ node: "B", before: "1", after: "0", state: "done" }],
          queue: ["B"],
          order: ["A"],
        },
      },
      {
        title: text("重复直到队列为空", "Repeat until the queue is empty"),
        description: text("继续弹出 B 释放 C。如果所有节点都进入输出序列，就没有环。", "Then pop B and release C. If every node enters the order, there is no cycle."),
        operation: text("processed === nodeCount", "processed === nodeCount"),
        decision: text("还有未输出节点但队列空了，才说明存在环。", "A cycle exists only when nodes remain but the queue is empty."),
        delta: text("order=[A,B,C]，拓扑排序完成。", "order=[A,B,C], topological sorting is complete."),
        topo: {
          nodes: [
            { id: "A", indegree: "0", state: "done" },
            { id: "B", indegree: "0", state: "done" },
            { id: "C", indegree: "0", state: "done" },
          ],
          edges: [{ from: "A", to: "B", state: "done" }, { from: "B", to: "C", state: "done" }],
          queue: [],
          order: ["A", "B", "C"],
        },
      },
    ],
    '["wrt","wrf","er","ett","rftt"]',
  );
}

function backtrackingTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "backtracking",
    "backtracking",
    text("选择树回溯", "Backtracking Decision Tree"),
    text("每一层做一个选择，递归后撤销选择并尝试下一个分支。", "Each level makes one choice, recurses, then undoes it and tries the next branch."),
    text("path 表示当前部分答案，used/剩余集合表示还能选择什么。", "path is the partial answer; used or remaining state defines available choices."),
    "often exponential, pruned by constraints",
    [
      {
        title: text("选择一个候选", "Choose one candidate"),
        description: text("把候选加入 path，并同步更新 used、棋盘或剩余目标。", "Add the candidate to path and update used, board, or remaining target."),
        array: cells([1, 2, 3], [0]),
        stack: [{ index: 0, value: "path=[1]", state: "active" }],
      },
      {
        title: text("进入下一层", "Descend"),
        description: text("下一层只看当前状态允许的候选，非法分支立即剪掉。", "The next level only sees candidates allowed by current state; illegal branches are pruned."),
        array: cells([1, 2, 3], [1], [0]),
        stack: [{ index: 0, value: "1" }, { index: 1, value: "2", state: "active" }],
        result: "path=[1,2]",
      },
      {
        title: text("撤销选择", "Undo choice"),
        description: text("递归返回后，撤销刚才的修改，保证兄弟分支看到干净状态。", "After recursion returns, undo the mutation so sibling branches see a clean state."),
        stack: [{ index: 0, value: "path=[1]" }],
      },
    ],
    "[1,2,3]",
  );
}

function dpLinearTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "dp-linear",
    "dp",
    text("一维动态规划", "One-dimensional DP"),
    text("把当前位置的答案写成前面若干状态的转移。", "Express the answer at the current position from earlier states."),
    text("dp[i] 的含义必须固定，转移和遍历顺序都围绕它展开。", "The meaning of dp[i] must be fixed; transition and iteration order follow it."),
    "usually O(n) or O(n * state) time",
    [
      {
        title: text("定义状态", "Define state"),
        description: text("例如 dp[i] 表示走到第 i 位、抢到第 i 间房、或使用前 i 个元素的最优值。", "For example, dp[i] can mean reaching i, robbing up to i, or the optimum using first i items."),
        dp: [[1, 2, null, null, null]],
        activeCell: { row: 0, col: 1 },
      },
      {
        title: text("写出转移来源", "Write transition sources"),
        description: text("当前格通常来自前一格、前两格、或若干可选前驱中的最优值。", "The current cell usually comes from the previous cell, two-back cell, or the best among valid predecessors."),
        dp: [[1, 2, 3, null, null]],
        activeCell: { row: 0, col: 2 },
        result: "dp[i] = combine(previous states)",
      },
      {
        title: text("滚动或取答案", "Roll or read answer"),
        description: text("如果只依赖少数前驱，可以压缩空间；最终答案来自最后一个或全局最优状态。", "If only a few predecessors are needed, compress space; final answer comes from the last or best state."),
        dp: [[1, 2, 3, 5, 8]],
        activeCell: { row: 0, col: 4 },
      },
    ],
    "n = 5",
  );
}

function dpGridTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "dp-grid",
    "dp",
    text("二维 DP 填表", "Two-dimensional DP Table"),
    text("状态通常由行列、两个序列位置或网格坐标共同决定。", "State is usually determined by row/column, two sequence positions, or grid coordinates."),
    text("每个格子只从已计算的邻居或子问题转移而来。", "Each cell transitions only from already computed neighbors or subproblems."),
    "usually O(rows * cols) time",
    [
      {
        title: text("初始化边界", "Initialize boundaries"),
        description: text("第一行、第一列或空串状态决定后续填表基础。", "The first row/column or empty-string state creates the base of the table."),
        dp: [[0, 1, 2], [1, null, null], [2, null, null]],
        activeCell: { row: 0, col: 2 },
      },
      {
        title: text("按依赖顺序填表", "Fill in dependency order"),
        description: text("当前格从上、左、左上或邻居状态中选择/组合。", "The current cell selects or combines from up, left, diagonal, or neighbor states."),
        dp: [[0, 1, 2], [1, 1, null], [2, null, null]],
        activeCell: { row: 1, col: 1 },
      },
      {
        title: text("读出目标格", "Read the target cell"),
        description: text("右下角、最后一行最大值或指定状态就是最终答案。", "The bottom-right, best final-row value, or requested state is the answer."),
        dp: [[0, 1, 2], [1, 1, 2], [2, 2, 2]],
        activeCell: { row: 2, col: 2 },
        result: "answer = target state",
      },
    ],
    "[[1,3,1],[1,5,1],[4,2,1]]",
  );
}

function greedyTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "greedy",
    "scan",
    text("贪心边界", "Greedy Boundary"),
    text("用局部最优选择维护一个当前最远、最优或最后可行边界。", "Use local choices to maintain the current farthest, best, or last feasible boundary."),
    text("每次选择都要能证明不会让未来更差，通常通过交换或覆盖区间证明。", "Each choice needs an exchange or coverage argument that it cannot hurt the future."),
    "usually O(n) time / O(1) space",
    [
      {
        title: text("维护当前可达范围", "Maintain reachable range"),
        description: text("扫描时记录当前区间能覆盖到的最远位置。", "During scanning, record the farthest position covered by the current range."),
        array: cells([2, 3, 1, 1, 4], [0]),
        pointers: [{ index: 0, label: "i" }, { index: 2, label: "far" }],
        result: "far = max(far, i + nums[i])",
      },
      {
        title: text("到达边界时做决定", "Commit at boundary"),
        description: text("当 i 走到当前边界，说明这一段必须用一次选择扩展到 far。", "When i reaches the current boundary, one choice is needed to extend to far."),
        array: cells([2, 3, 1, 1, 4], [2], [0, 1]),
        pointers: [{ index: 2, label: "end" }, { index: 4, label: "far" }],
      },
      {
        title: text("覆盖目标", "Cover target"),
        description: text("最远边界覆盖终点或所有片段后，得到最少步数/可行性/分割点。", "Once the farthest boundary covers the goal or all segments, steps/feasibility/cuts are known."),
        result: "greedy answer",
      },
    ],
    "[2,3,1,1,4]",
  );
}

function heapTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "heap",
    "heap",
    text("优先队列候选集", "Priority-queue Candidates"),
    text("堆里只保留当前最需要被取出的候选。", "The heap keeps the candidate that should be taken next."),
    text("固定大小堆用于保留前 k 个候选，双堆用于维护左右两半平衡。", "Fixed-size heaps retain top-k candidates; two heaps balance lower and upper halves."),
    "often O(n log k) or O(n log n)",
    [
      {
        title: text("把候选入堆", "Push candidates"),
        description: text("候选可以是数值、频次、链表节点或数据流中的一侧。", "Candidates can be values, frequencies, list nodes, or one side of a stream."),
        array: cells([3, 2, 1, 5, 6, 4], [0, 1, 2]),
        queue: ["3", "2", "1"],
      },
      {
        title: text("弹出或裁剪", "Pop or trim"),
        description: text("超过固定大小时弹出较弱候选；合并题则弹出最小/最大节点后补入后继。", "If size exceeds the limit, pop the weaker candidate; merging pops a node then pushes its successor."),
        array: cells([3, 2, 1, 5, 6, 4], [4], [0, 1, 2]),
        queue: ["4", "5", "6"],
        result: "heap keeps best candidates",
      },
      {
        title: text("堆顶就是下一步", "Top drives next action"),
        description: text("堆顶持续提供当前第 k 大、最高频、最小节点或中位数边界。", "The top gives the current kth largest, highest frequency, smallest node, or median boundary."),
        result: "answer from heap top(s)",
      },
    ],
    "[3,2,1,5,6,4]\nk=2",
  );
}

function sortingTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "sorting",
    "scan",
    text("排序后扫描", "Sort Then Scan"),
    text("排序把局部关系变成相邻关系，再线性合并或选择。", "Sorting turns local relationships into adjacent relationships, then a scan merges or selects."),
    text("排序后的相邻元素、区间端点或候选顺序承载了核心信息。", "After sorting, adjacent values, interval endpoints, or candidate order carry the main information."),
    "O(n log n) time plus scan",
    [
      {
        title: text("按关键字排序", "Sort by key"),
        description: text("区间按左端点、数字按大小、字符串按签名排序。", "Intervals sort by start, numbers by value, and strings by signature."),
        array: cells(["1-3", "2-6", "8-10", "15-18"], [0]),
      },
      {
        title: text("比较当前和最后答案", "Compare with last answer"),
        description: text("当前项如果能并入最后一段，就扩展边界；否则开启新段。", "If current item merges into the last answer, extend the boundary; otherwise start a new segment."),
        array: cells(["1-3", "2-6", "8-10", "15-18"], [1], [0]),
        result: "[1,6]",
      },
      {
        title: text("线性完成", "Finish linearly"),
        description: text("排序承担全局顺序，后续只需要一次扫描。", "Sorting provides global order; the rest is one scan."),
        array: cells(["1-6", "8-10", "15-18"], [], [0, 1, 2]),
      },
    ],
    "[[1,3],[2,6],[8,10],[15,18]]",
  );
}

function bitTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "bit",
    "bit",
    text("位运算状态压缩", "Bitwise State Compression"),
    text("把十进制值拆成位，再看每一位如何被翻转、保留或清零。", "Break values into bits and watch each bit flip, stay, or clear."),
    text("先写清楚状态变量代表什么，再用一条位运算更新它。", "Define what the compact state means, then update it with one bit operation."),
    "O(n) time / O(1) or compact space",
    [
      {
        title: text("先定义压缩状态", "Define the compact state"),
        description: text("示例用 acc 记录“哪些位出现了奇数次”。初始没有任何数，所以 acc=000。", "In this example, acc records which bits appeared an odd number of times. Before reading anything, acc=000."),
        operation: text("acc = 0", "acc = 0"),
        decision: text("空前缀没有已出现的位。", "The empty prefix has no active bits."),
        delta: text("状态从完整历史压缩成 3 个二进制位。", "The whole history is represented by three bits."),
        bitRows: [bitRow("acc", "0", "000", [], "active", "odd-count bits")],
        array: cells([4, 1, 2, 1, 2]),
      },
      {
        title: text("读入一个值并对齐位", "Read one value and align bits"),
        description: text("当前数也写成同样宽度的二进制，才能逐位计算。", "Write the current value with the same bit width before operating bit by bit."),
        operation: text("x = 4 -> 100", "x = 4 -> 100"),
        decision: text("最高位从 0 翻到 1，说明这个位目前出现奇数次。", "The highest bit flips from 0 to 1, so it has appeared an odd number of times."),
        delta: text("acc: 000 -> 100。", "acc: 000 -> 100."),
        bitRows: [
          bitRow("acc before", "0", "000"),
          bitRow("x", "4", "100", [0], "active"),
          bitRow("acc after", "4", "100", [0], "done"),
        ],
        array: cells([4, 1, 2, 1, 2], [0]),
      },
      {
        title: text("重复模式会抵消", "Repeated patterns cancel"),
        description: text("如果同一个数再次出现，完全相同的位会被 XOR 翻回去。", "When the same value appears again, XOR flips the same bits back."),
        operation: text("acc = acc ^ x", "acc = acc ^ x"),
        decision: text("x ^ x = 0，所以成对元素不会留在状态里。", "x ^ x = 0, so paired values leave no trace."),
        delta: text("状态只留下还没有配对抵消的信息。", "The state only keeps information that has not been paired away."),
        bitRows: [
          bitRow("acc before", "5", "101"),
          bitRow("x", "1", "001", [2], "active"),
          bitRow("acc after", "4", "100", [2], "done"),
        ],
        array: cells([4, 1, 2, 1, 2], [3], [0, 1, 2]),
        result: "remaining state = answer clue",
      },
    ],
    "[4,1,2,1,2]",
  );
}

function designTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "design",
    "design",
    text("数据结构协同", "Data-structure Coordination"),
    text("设计题通常把查询结构和顺序结构组合起来。", "Design problems usually combine a lookup structure with an order-maintenance structure."),
    text("每个操作都要同时维护所有内部结构的一致性。", "Every operation must keep all internal structures consistent."),
    "operation-specific, often O(1) or O(log n)",
    [
      {
        title: text("定义内部状态", "Define internal state"),
        description: text("例如哈希表负责定位节点，链表/栈/Trie 负责维护顺序或前缀结构。", "For example, a map locates nodes while a list/stack/trie maintains order or prefixes."),
        hashRows: [{ key: "key", value: "node", state: "active" }],
        array: cells(["head", "A", "B", "tail"], [1]),
      },
      {
        title: text("执行一次操作", "Run one operation"),
        description: text("put/get/push/search 不只是返回值，还要更新最近使用、最小值或路径节点。", "put/get/push/search returns a value and also updates recency, min state, or path nodes."),
        hashRows: [{ key: "A", value: "moved front", state: "match" }, { key: "B", value: "kept" }],
        array: cells(["head", "B", "A", "tail"], [2], [1]),
      },
      {
        title: text("检查一致性", "Check consistency"),
        description: text("操作结束后，所有结构必须描述同一个真实状态。", "After the operation, every structure must describe the same real state."),
        result: "map/list/stack consistent",
      },
    ],
    "operations = [[put],[get],...]",
  );
}

function aiTemplate(problem: VisualProblem, key: TemplateKey): AlgorithmVisualization {
  if (key === "ai-knn") {
    return makeTemplate(
      problem,
      key,
      "numeric",
      text("距离排序投票", "Distance Ranking and Vote"),
      text("先计算 query 到每个样本的距离，再让最近的 k 个样本投票。", "Compute distance from query to each point, then vote among the nearest k samples."),
      text("距离只用于排序，平方距离通常足够。", "Distance is only used for ranking, so squared distance is usually enough."),
      "O(n log n) or O(n log k) time",
      [
        { title: text("计算距离", "Compute distances"), description: text("对每个训练点求平方距离。", "Compute squared distance to each training point."), array: cells(["A:0.05", "A:1.45", "B:46.1"], [0]), result: "nearest first" },
        { title: text("选 k 个最近", "Take k nearest"), description: text("只保留最近的 k 个标签。", "Keep only the nearest k labels."), array: cells(["A", "A", "B"], [0, 1, 2]), result: "k labels" },
        { title: text("多数投票", "Majority vote"), description: text("票数最多的标签成为预测结果，平票按题目规则处理。", "The most frequent label becomes the prediction; ties follow problem rules."), hashRows: [{ key: "A", value: "2", state: "match" }, { key: "B", value: "1" }], result: "prediction = A" },
      ],
      '[[0,0],[1,1],[5,5]]\n["A","A","B"]',
    );
  }
  if (key === "ai-kmeans") {
    return makeTemplate(
      problem,
      key,
      "numeric",
      text("聚类分配步骤", "Cluster Assignment Step"),
      text("固定中心点，只执行一次样本到最近中心的分配。", "Keep centroids fixed and assign each point to its nearest centroid once."),
      text("本题不是完整训练循环，不更新中心点。", "This is not the full training loop; centroids are not updated."),
      "O(points * centroids * dimensions)",
      [
        { title: text("固定中心", "Keep centroids fixed"), description: text("当前中心作为比较基准。", "Current centroids are the comparison anchors."), array: cells(["C0(0,0)", "C1(10,10)"], [0, 1]) },
        { title: text("逐点比较距离", "Compare distances per point"), description: text("每个样本独立选择最近中心。", "Each sample independently chooses the nearest centroid."), array: cells(["P0", "P1", "P2"], [1]), hashRows: [{ key: "P1->C0", value: "near", state: "match" }] },
        { title: text("输出簇编号", "Return cluster ids"), description: text("输出每个样本的中心编号，下一轮训练才会更新中心。", "Return each point's centroid id; centroid updates belong to the next training step."), result: "[0, 0, 1]" },
      ],
      "[[0,0],[1,1],[8,8]]\n[[0,0],[10,10]]",
    );
  }
  if (key === "ai-attention") {
    return makeTemplate(
      problem,
      key,
      "numeric",
      text("注意力分数流", "Attention Score Flow"),
      text("query 与 key 打分，softmax 后加权 value。", "Score query against keys, softmax the scores, then weight values."),
      text("mask 或缩放只影响 softmax 前的分数，value 加权使用归一化概率。", "Masking or scaling affects pre-softmax scores; value weighting uses normalized probabilities."),
      "O(tokens * dim)",
      [
        { title: text("点积打分", "Dot-product scores"), description: text("query 和每个 key 做点积，并按维度缩放。", "Dot query with each key and scale by dimension."), array: cells(["0.71", "0.00"], [0]) },
        { title: text("应用 mask / softmax", "Apply mask and softmax"), description: text("不可见位置概率归零，可见位置归一化。", "Masked positions get zero probability; visible scores normalize."), array: cells(["0.67", "0.33", "0.00"], [0, 1], [2]) },
        { title: text("加权 value", "Weight values"), description: text("把每个 value 乘以对应概率再相加。", "Multiply each value by its probability and sum."), result: "weighted value vector" },
      ],
      "[1,0]\n[[1,0],[0,1]]\n[[10,0],[0,10]]",
    );
  }
  if (key === "ai-softmax") {
    return makeTemplate(
      problem,
      key,
      "numeric",
      text("稳定 Softmax", "Stable Softmax"),
      text("先减最大值防止指数溢出，再归一化并读取目标概率。", "Subtract the max to avoid overflow, normalize, then read target probability."),
      text("减去同一个常数不会改变 softmax 概率。", "Subtracting the same constant does not change softmax probabilities."),
      "O(classes) time / O(classes) space",
      [
        { title: text("减最大 logit", "Subtract max logit"), description: text("把最大值平移到 0，其他值变成非正数。", "Shift the maximum to 0 and all other logits to non-positive values."), array: cells(["0", "-1", "-1.9"], [0]) },
        { title: text("计算指数和", "Sum exponentials"), description: text("对平移后的 logits 求 exp 并求和。", "Exponentiate shifted logits and sum them."), array: cells(["1.00", "0.37", "0.15"], [0, 1, 2]), result: "denom = 1.52" },
        { title: text("目标负对数概率", "Target negative log probability"), description: text("交叉熵就是目标类别 softmax 概率的负对数。", "Cross entropy is the negative log probability of the target class."), result: "loss = -log(p[target])" },
      ],
      "[2.0,1.0,0.1]\n0",
    );
  }
  return makeTemplate(
    problem,
    "ai-logistic",
    "numeric",
    text("数值流跟踪", "Numeric Flow"),
    text("把输入向量、权重、归一化和输出逐步拆开。", "Separate input vectors, weights, normalization, and output step by step."),
    text("先检查维度，再检查稳定性和四舍五入规则。", "Check dimensions first, then stability and rounding rules."),
    "O(dimensions) or O(items * dimensions)",
    [
      { title: text("对齐维度", "Align dimensions"), description: text("确认向量、矩阵或样本的维度匹配。", "Confirm that vectors, matrices, or samples have matching dimensions."), array: cells(["w0*x0", "w1*x1", "bias"], [0, 1]) },
      { title: text("计算中间分数", "Compute intermediate score"), description: text("线性打分、距离或归一化前分数先单独算清楚。", "Compute the linear score, distance, or pre-normalization score separately."), result: "z = w dot x + b" },
      { title: text("映射到输出", "Map to output"), description: text("最后经过 sigmoid、归一化或题目指定的舍入格式输出。", "Finally apply sigmoid, normalization, or the requested rounding format."), result: "formatted answer" },
    ],
    "[0.5,-0.25]\n0.1\n[2.0,4.0]",
  );
}

function scanTemplate(problem: VisualProblem): AlgorithmVisualization {
  return makeTemplate(
    problem,
    "scan",
    "scan",
    text("一次扫描状态", "Single-pass State"),
    text("把题目拆成当前元素、已处理前缀和答案状态。", "Split the problem into current item, processed prefix, and answer state."),
    text("每一步只基于当前元素和少量状态更新答案。", "Each step updates the answer from the current item and a small amount of state."),
    "usually O(n) time",
    [
      {
        title: text("定义扫描状态", "Define scan state"),
        description: text("先写清楚状态变量表示什么，例如 best、count、candidate 或 last。", "State what variables mean, such as best, count, candidate, or last."),
        array: cells([2, 2, 1, 1, 1, 2, 2], [0]),
        result: "state initialized",
      },
      {
        title: text("逐项更新", "Update item by item"),
        description: text("读入当前元素后，只做常数次状态变化。", "After reading the current item, perform only constant state changes."),
        array: cells([2, 2, 1, 1, 1, 2, 2], [4], [0, 1, 2, 3]),
        result: "candidate / best updated",
      },
      {
        title: text("得到最终状态", "Read final state"),
        description: text("循环结束时，状态变量直接给出答案或需要一次简单校验。", "At loop end, state directly gives the answer or needs one simple validation."),
        result: "answer from state",
      },
    ],
    "[2,2,1,1,1,2,2]",
  );
}

function singleNumberCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "arrays",
    "bit",
    text("异或逐项抵消", "XOR Pair Cancellation"),
    text("用 acc 扫描所有数字；重复出现的数字会把自己抵消掉。", "Scan with acc; every repeated value cancels itself out."),
    text("处理到当前位置后，acc 等于已扫描前缀里所有数字的异或结果。", "After each position, acc is the XOR of every value in the scanned prefix."),
    "O(n) time / O(1) space",
    [
      {
        title: text("初始化为空状态", "Start with an empty state"),
        description: text("还没有读任何数，acc=0。这里用 3 位只是为了看清样例里的 1、2、4。", "Before reading any value, acc=0. We use 3 bits only to make 1, 2, and 4 visible."),
        operation: text("acc = 0", "acc = 0"),
        decision: text("0 和任何数异或都等于那个数。", "0 XOR any value gives that value."),
        delta: text("准备从左到右扫描。", "Prepare to scan left to right."),
        array: cells([4, 1, 2, 1, 2]),
        bitRows: [bitRow("acc", "0", "000", [], "active", "没有未抵消的位")],
        variables: [{ name: "acc", value: "0" }],
      },
      {
        title: text("读 4", "Read 4"),
        description: text("4 的二进制是 100，和 000 异或后保留下来。", "4 is 100 in binary; XOR with 000 keeps it."),
        operation: text("acc = 0 ^ 4", "acc = 0 ^ 4"),
        decision: text("4 目前只出现一次。", "4 has appeared once so far."),
        delta: text("acc: 000 -> 100。", "acc: 000 -> 100."),
        array: cells([4, 1, 2, 1, 2], [0]),
        bitRows: [
          bitRow("acc before", "0", "000"),
          bitRow("x", "4", "100", [0], "active"),
          bitRow("acc after", "4", "100", [0], "done"),
        ],
        variables: [{ name: "acc", value: "4", changed: true }],
      },
      {
        title: text("读 1", "Read 1"),
        description: text("1 只影响最低位；现在 acc 同时记住 4 和 1 都出现了奇数次。", "1 only affects the lowest bit; acc now records that both 4 and 1 appeared odd times."),
        operation: text("acc = 4 ^ 1", "acc = 4 ^ 1"),
        decision: text("不同的位会被合并到同一个状态里。", "Different bits can coexist in the same compact state."),
        delta: text("acc: 100 -> 101。", "acc: 100 -> 101."),
        array: cells([4, 1, 2, 1, 2], [1], [0]),
        bitRows: [
          bitRow("acc before", "4", "100"),
          bitRow("x", "1", "001", [2], "active"),
          bitRow("acc after", "5", "101", [2], "done"),
        ],
        variables: [{ name: "acc", value: "5", changed: true }],
      },
      {
        title: text("读 2", "Read 2"),
        description: text("2 影响中间位，acc 变成 111。此时还不能下结论，因为后面可能抵消。", "2 affects the middle bit, so acc becomes 111. We cannot conclude yet because later values may cancel."),
        operation: text("acc = 5 ^ 2", "acc = 5 ^ 2"),
        decision: text("每一步只更新当前数对应的位。", "Each step only flips the bits of the current value."),
        delta: text("acc: 101 -> 111。", "acc: 101 -> 111."),
        array: cells([4, 1, 2, 1, 2], [2], [0, 1]),
        bitRows: [
          bitRow("acc before", "5", "101"),
          bitRow("x", "2", "010", [1], "active"),
          bitRow("acc after", "7", "111", [1], "done"),
        ],
        variables: [{ name: "acc", value: "7", changed: true }],
      },
      {
        title: text("再次读到 1", "Read 1 again"),
        description: text("第二个 1 会把第一个 1 留下的最低位翻回 0。", "The second 1 flips the lowest bit left by the first 1 back to 0."),
        operation: text("acc = 7 ^ 1", "acc = 7 ^ 1"),
        decision: text("同一个数出现两次时，所有相同位都被抵消。", "When the same value appears twice, all identical bits cancel."),
        delta: text("acc: 111 -> 110，1 已经消失。", "acc: 111 -> 110; 1 is gone."),
        array: cells([4, 1, 2, 1, 2], [3], [0, 1, 2]),
        bitRows: [
          bitRow("acc before", "7", "111"),
          bitRow("x", "1", "001", [2], "active"),
          bitRow("acc after", "6", "110", [2], "done"),
        ],
        variables: [{ name: "acc", value: "6", changed: true }],
      },
      {
        title: text("再次读到 2，剩下 4", "Read 2 again; 4 remains"),
        description: text("第二个 2 抵消中间位，最后只剩 100，也就是十进制 4。", "The second 2 cancels the middle bit, leaving 100, which is decimal 4."),
        operation: text("acc = 6 ^ 2", "acc = 6 ^ 2"),
        decision: text("所有成对数字都抵消后，未配对数字就是答案。", "After all paired values cancel, the unpaired value is the answer."),
        delta: text("acc: 110 -> 100，返回 4。", "acc: 110 -> 100; return 4."),
        array: cells([4, 1, 2, 1, 2], [4], [0, 1, 2, 3]),
        bitRows: [
          bitRow("acc before", "6", "110"),
          bitRow("x", "2", "010", [1], "active"),
          bitRow("acc after", "4", "100", [1], "done"),
        ],
        variables: [{ name: "acc", value: "4", changed: true }],
        result: "answer = 4",
      },
    ],
    "[4,1,2,1,2]",
  );
}

function addTwoNumbersCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("链表逐位相加", "Linked-list Digit Addition"),
    text("两个指针同步向后走，carry 只影响下一位。", "Move both list pointers together; carry only affects the next digit."),
    text("当前输出节点只由 l1.val、l2.val 和 carry 决定。", "The current output node depends only on l1.val, l2.val, and carry."),
    "O(max(m,n)) time / O(max(m,n)) space",
    [
      {
        title: text("从最低位开始", "Start at the least significant digit"),
        description: text("链表头就是个位，先把两个头节点和 carry=0 对齐。", "The heads are the ones digits, so align both heads with carry=0."),
        operation: text("sum = 2 + 5 + 0", "sum = 2 + 5 + 0"),
        decision: text("sum < 10，不产生进位。", "sum < 10, so no carry is produced."),
        delta: text("输出 7，两个输入指针后移。", "Append 7 and advance both input pointers."),
        array: cells(["l1:2", "l1:4", "l1:3"], [0]),
        pointers: [{ index: 0, label: "p1/p2" }],
        variables: [{ name: "carry", value: "0" }, { name: "digit", value: "7", changed: true }],
        result: "out = 7",
      },
      {
        title: text("处理中间位", "Process the middle digit"),
        description: text("4 + 6 产生进位，当前节点只写个位。", "4 + 6 creates a carry; the output node stores only the ones digit."),
        operation: text("sum = 4 + 6 + 0", "sum = 4 + 6 + 0"),
        decision: text("sum >= 10，所以 digit=sum%10，carry=1。", "sum >= 10, so digit=sum%10 and carry=1."),
        delta: text("追加 0，把 carry 传给下一轮。", "Append 0 and pass carry to the next round."),
        array: cells(["2+5", "4+6", "3+4"], [1], [0]),
        pointers: [{ index: 1, label: "p1/p2" }],
        variables: [{ name: "sum", value: "10", changed: true }, { name: "carry", value: "1", changed: true }],
        result: "out = 7 -> 0",
      },
      {
        title: text("最后一位带进位", "Last digit with carry"),
        description: text("下一位把 carry 一起加进去，得到最终链表。", "The next digit includes carry and finishes the output list."),
        operation: text("sum = 3 + 4 + 1", "sum = 3 + 4 + 1"),
        decision: text("sum=8，不再产生额外节点。", "sum=8, so no extra tail node is needed."),
        delta: text("追加 8，输出链表为 7 -> 0 -> 8。", "Append 8; output is 7 -> 0 -> 8."),
        array: cells(["2+5", "4+6", "3+4"], [2], [0, 1, 2]),
        variables: [{ name: "carry", value: "0", changed: true }],
        result: "answer = [7,0,8]",
      },
    ],
    "[2,4,3]\n[5,6,4]",
  );
}

function validParenthesesCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "stack",
    "stack",
    text("括号匹配栈", "Bracket Matching Stack"),
    text("左括号压入期望的右括号，右括号必须匹配栈顶。", "Push the expected closing bracket; each closing bracket must match the stack top."),
    text("栈顶永远是下一个最内层位置必须出现的右括号。", "The stack top is always the closing bracket required by the innermost open group."),
    "O(n) time / O(n) space",
    [
      {
        title: text("读到左括号", "Read an opening bracket"),
        description: text("遇到 ( 时，不压 (，而是压入它期待的 )。", "For (, push the expected ) instead of the raw opening bracket."),
        operation: text("push(')')", "push(')')"),
        decision: text("左括号只建立一个未来约束。", "An opening bracket only creates a future requirement."),
        delta: text("栈顶变成 )。", "The stack top becomes )."),
        chars: cells(["(", "[", "]", ")"], [0]),
        stack: [{ index: 0, value: ")", state: "active" }],
      },
      {
        title: text("嵌套括号入栈", "Push nested requirement"),
        description: text("[ 在更内层，所以 ] 必须先于 ) 被匹配。", "[ is nested deeper, so ] must be matched before )."),
        operation: text("push(']')", "push(']')"),
        decision: text("新约束覆盖在旧约束上方。", "The new requirement sits above the old one."),
        delta: text("栈从 [)] 变成 [), ]]。", "The stack changes from [)] to [), ]]."),
        chars: cells(["(", "[", "]", ")"], [1], [0]),
        stack: [{ index: 0, value: ")" }, { index: 1, value: "]", state: "active" }],
      },
      {
        title: text("右括号匹配栈顶", "Closing bracket matches top"),
        description: text("当前 ] 必须等于栈顶 ]，匹配后弹出。", "The current ] must equal the stack top ]; then pop it."),
        operation: text("pop() == ']'", "pop() == ']'"),
        decision: text("如果不相等，说明闭合顺序错了。", "If it differs, the closing order is invalid."),
        delta: text("内层约束已完成，继续等待 )。", "The inner requirement is resolved; wait for )."),
        chars: cells(["(", "[", "]", ")"], [2], [0, 1]),
        stack: [{ index: 0, value: ")" }],
      },
      {
        title: text("结束时栈为空", "Stack empty at finish"),
        description: text("所有期望的右括号都被按顺序消费，字符串有效。", "Every expected closing bracket is consumed in order, so the string is valid."),
        operation: text("stack.length === 0", "stack.length === 0"),
        decision: text("没有剩余未闭合括号。", "No unclosed bracket remains."),
        delta: text("返回 true。", "Return true."),
        chars: cells(["(", "[", "]", ")"], [], [0, 1, 2, 3]),
        stack: [],
        result: "valid = true",
      },
    ],
    "()[]{}",
  );
}

function maximumSubarrayCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("Kadane 当前段", "Kadane Current Segment"),
    text("每一步决定：接在前一段后面，还是从当前数重新开始。", "At each item, decide whether to extend the previous segment or restart here."),
    text("current 是必须以当前下标结尾的最大和；best 是目前见过的最大和。", "current is the best sum ending at i; best is the best sum seen so far."),
    "O(n) time / O(1) space",
    [
      {
        title: text("初始化第一个数", "Initialize with the first value"),
        description: text("当前段只能包含 -2，best 也暂时是 -2。", "The current segment can only contain -2, and best is also -2."),
        operation: text("current = best = nums[0]", "current = best = nums[0]"),
        decision: text("没有前驱可接。", "There is no predecessor to extend."),
        delta: text("current=-2, best=-2。", "current=-2, best=-2."),
        array: cells([-2, 1, -3, 4, -1, 2, 1, -5, 4], [0]),
        variables: [{ name: "current", value: "-2", changed: true }, { name: "best", value: "-2", changed: true }],
      },
      {
        title: text("遇到 1 时重启", "Restart at 1"),
        description: text("接上 -2 会变小，所以从 1 重新开段。", "Extending -2 would be worse, so restart the segment at 1."),
        operation: text("current = max(1, -2 + 1)", "current = max(1, -2 + 1)"),
        decision: text("单独取当前数更优。", "Taking the current value alone is better."),
        delta: text("current=1，best 更新为 1。", "current=1, best becomes 1."),
        array: cells([-2, 1, -3, 4, -1, 2, 1, -5, 4], [1], [0]),
        variables: [{ name: "current", value: "1", changed: true }, { name: "best", value: "1", changed: true }],
      },
      {
        title: text("在 4 处再次重启", "Restart at 4"),
        description: text("前面的 current 已经是负数，保留它只会拖累后续。", "The previous current is negative, so keeping it would only hurt future sums."),
        operation: text("current = max(4, -2 + 4)", "current = max(4, -2 + 4)"),
        decision: text("从 4 开始的新段更好。", "A new segment starting at 4 is better."),
        delta: text("候选答案变成 [4]，best=4。", "The candidate segment is [4], best=4."),
        array: cells([-2, 1, -3, 4, -1, 2, 1, -5, 4], [3], [0, 1, 2]),
        pointers: [{ index: 3, label: "start/i" }],
        variables: [{ name: "current", value: "4", changed: true }, { name: "best", value: "4", changed: true }],
      },
      {
        title: text("正贡献连续扩张", "Extend through positive contribution"),
        description: text("-1 会降低 current，但后面 +2、+1 让整段达到最大。", "-1 lowers current, but +2 and +1 make this segment optimal."),
        operation: text("current = (((4 - 1) + 2) + 1)", "current = (((4 - 1) + 2) + 1)"),
        decision: text("current 始终为正，继续接上后续数字。", "current stays positive, so keep extending."),
        delta: text("best 更新为 6。", "best becomes 6."),
        array: cells([-2, 1, -3, 4, -1, 2, 1, -5, 4], [6], [3, 4, 5, 6]),
        pointers: [{ index: 3, label: "start" }, { index: 6, label: "i" }],
        variables: [{ name: "current", value: "6", changed: true }, { name: "best", value: "6", changed: true }],
        result: "answer = 6",
      },
    ],
    "[-2,1,-3,4,-1,2,1,-5,4]",
  );
}

function climbingStairsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("爬楼梯滚动 DP", "Climbing Stairs Rolling DP"),
    text("到第 i 阶只能从 i-1 或 i-2 来。", "Step i can only be reached from i-1 or i-2."),
    text("ways[i] = ways[i-1] + ways[i-2]，滚动变量保存最近两格。", "ways[i] = ways[i-1] + ways[i-2]; rolling variables keep the last two states."),
    "O(n) time / O(1) space",
    [
      {
        title: text("定义前两阶", "Define the first two states"),
        description: text("到 1 阶有 1 种，到 2 阶有 2 种。", "There is 1 way to reach step 1 and 2 ways to reach step 2."),
        operation: text("prev2=1, prev1=2", "prev2=1, prev1=2"),
        decision: text("它们是后续递推的边界。", "They are the recurrence base cases."),
        delta: text("初始化最近两格。", "Initialize the two rolling states."),
        dp: [[1, 2, null, null, null]],
        dpCols: ["1", "2", "3", "4", "5"],
        activeCell: { row: 0, col: 1 },
        variables: [{ name: "prev2", value: "1" }, { name: "prev1", value: "2" }],
      },
      {
        title: text("计算第 3 阶", "Compute step 3"),
        description: text("最后一步走 1 阶来自第 2 阶，走 2 阶来自第 1 阶。", "The final move can be 1 step from step 2 or 2 steps from step 1."),
        operation: text("cur = prev1 + prev2 = 3", "cur = prev1 + prev2 = 3"),
        decision: text("两类路径互不重叠，可以相加。", "The two path groups do not overlap, so they can be added."),
        delta: text("ways[3]=3。", "ways[3]=3."),
        dp: [[1, 2, 3, null, null]],
        dpCols: ["1", "2", "3", "4", "5"],
        activeCell: { row: 0, col: 2 },
        dependencies: [{ row: 0, col: 0 }, { row: 0, col: 1 }],
        variables: [{ name: "cur", value: "3", changed: true }],
      },
      {
        title: text("滚动到第 5 阶", "Roll to step 5"),
        description: text("每次只保留最近两项，最终读出第 5 阶。", "Only the last two states are kept; read the state at step 5."),
        operation: text("5 = 3 + 2, 8 = 5 + 3", "5 = 3 + 2, 8 = 5 + 3"),
        decision: text("更早状态不再被后续直接使用。", "Older states are no longer directly needed."),
        delta: text("答案是 8。", "The answer is 8."),
        dp: [[1, 2, 3, 5, 8]],
        dpCols: ["1", "2", "3", "4", "5"],
        activeCell: { row: 0, col: 4 },
        dependencies: [{ row: 0, col: 2 }, { row: 0, col: 3 }],
        result: "answer = 8",
      },
    ],
    "5",
  );
}

function containerWaterCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "two-pointers",
    "pointers",
    text("对撞指针短板", "Opposite Pointers and the Shorter Wall"),
    text("面积由较短边决定，所以每次移动短板才可能变好。", "Area is limited by the shorter wall, so only moving the shorter wall can improve it."),
    text("当短板被固定时，向内移动长板只会让宽度变小且高度不增。", "With the shorter wall fixed, moving the taller wall inward only shrinks width without raising the limit."),
    "O(n) time / O(1) space",
    [
      {
        title: text("从最宽容器开始", "Start with the widest container"),
        description: text("左右端点给出最大宽度，先计算当前面积。", "The two ends provide maximum width; compute that area first."),
        operation: text("area = min(1,7) * 8 = 8", "area = min(1,7) * 8 = 8"),
        decision: text("左边更短，瓶颈在左边。", "The left wall is shorter, so it is the bottleneck."),
        delta: text("best=8，左指针右移。", "best=8, move left rightward."),
        array: cells([1, 8, 6, 2, 5, 4, 8, 3, 7], [0, 8]),
        pointers: [{ index: 0, label: "L" }, { index: 8, label: "R" }],
        variables: [{ name: "width", value: "8" }, { name: "best", value: "8", changed: true }],
      },
      {
        title: text("左墙升高后更新答案", "Update after the left wall rises"),
        description: text("L=1 的高度 8 与 R=8 的高度 7 形成更大面积。", "Height 8 at L=1 with height 7 at R=8 gives a larger area."),
        operation: text("area = min(8,7) * 7 = 49", "area = min(8,7) * 7 = 49"),
        decision: text("右边 7 是短板，移动右指针。", "Right wall 7 is now the shorter side, so move right."),
        delta: text("best 更新为 49。", "best becomes 49."),
        array: cells([1, 8, 6, 2, 5, 4, 8, 3, 7], [1, 8], [0]),
        pointers: [{ index: 1, label: "L" }, { index: 8, label: "R" }],
        variables: [{ name: "area", value: "49", changed: true }, { name: "best", value: "49", changed: true }],
      },
      {
        title: text("继续排除不可能边界", "Keep discarding impossible walls"),
        description: text("每次只移动短板，所有被跳过的同宽或更窄容器都不可能超过当前 best。", "Move only the shorter wall; skipped containers with no more width cannot beat best."),
        operation: text("while L < R", "while L < R"),
        decision: text("短板决定上限。", "The shorter side determines the upper bound."),
        delta: text("遍历结束后 best 保持 49。", "At the end best remains 49."),
        array: cells([1, 8, 6, 2, 5, 4, 8, 3, 7], [], [0, 1, 2, 3, 4, 5, 6, 7, 8]),
        result: "answer = 49",
      },
    ],
    "[1,8,6,2,5,4,8,3,7]",
  );
}

function findDuplicateCurated(problem: VisualProblem): AlgorithmVisualization {
  const mappingEdges: VisualGraphEdge[] = [
    { from: "0", to: "1" },
    { from: "1", to: "3" },
    { from: "2", to: "4" },
    { from: "3", to: "2" },
    { from: "4", to: "2" },
  ];
  return makeCurated(
    problem,
    "linked-list-pointers",
    "graph",
    text("Floyd 环入口定位重复数", "Floyd Cycle Entry Finds the Duplicate"),
    text("把每个数组位置看成节点，边从下标 i 指向 nums[i]。重复值就是环入口。", "Treat each array index as a node with an edge i -> nums[i]. The duplicate value is the cycle entry."),
    text("slow 每次走一步 nums[slow]，fast 每次走两步 nums[nums[fast]]；相遇后从起点同步走到环入口。", "slow moves one edge via nums[slow], fast moves two via nums[nums[fast]]; after meeting, move from the start and meeting point together to the entry."),
    "O(n) time / O(1) space",
    [
      {
        title: text("先把数组看成指向关系", "View the array as pointers"),
        description: text("样例 nums=[1,3,4,2,2]。不是在数组下标上二分；每个值表示下一步要跳到哪个下标。", "For nums=[1,3,4,2,2], this is not binary search over indexes; each value tells which index to jump to next."),
        operation: text("edge: i -> nums[i]", "edge: i -> nums[i]"),
        decision: text("数值范围是 1..n，所以从 nums[0] 出发一定会进入 1..n 里的某个环。", "Values are in 1..n, so starting from nums[0] must eventually enter a cycle inside 1..n."),
        delta: text("0->1->3->2->4->2，节点 2 被重复指向。", "0->1->3->2->4->2; node 2 is pointed to more than once."),
        array: cells(["0:1", "1:3", "2:4", "3:2", "4:2"]),
        graph: {
          nodes: [{ id: "0" }, { id: "1", state: "active" }, { id: "2", state: "candidate" }, { id: "3" }, { id: "4" }],
          edges: mappingEdges,
        },
        variables: [{ name: "nums", value: "[1,3,4,2,2]" }, { name: "meaning", value: "index -> value" }],
      },
      {
        title: text("初始化 slow 和 fast", "Initialize slow and fast"),
        description: text("官方代码从 nums[0] 开始，所以 slow=fast=1。这里的 1 是当前所在节点，也是数组里的一个值。", "The official code starts from nums[0], so slow=fast=1. This 1 is the current node, and it is also a value in the array."),
        operation: text("slow = fast = nums[0] = 1", "slow = fast = nums[0] = 1"),
        decision: text("从 0 走一步进入有效值域，之后每次都用 nums[current] 找下一节点。", "Move one step from 0 into the valid value range, then use nums[current] for every next node."),
        delta: text("两个指针都站在节点 1。", "Both pointers stand at node 1."),
        array: cells(["0:1", "1:3", "2:4", "3:2", "4:2"], [1]),
        pointers: [{ index: 1, label: "slow/fast" }],
        graph: {
          nodes: [{ id: "0", state: "done" }, { id: "1", state: "active" }, { id: "2" }, { id: "3" }, { id: "4" }],
          edges: [{ from: "0", to: "1", state: "done" }, ...mappingEdges.slice(1)],
          frontier: ["slow=1", "fast=1"],
        },
        variables: [{ name: "slow", value: "1", changed: true }, { name: "fast", value: "1", changed: true }],
      },
      {
        title: text("第一次移动：一慢两快", "First move: one step and two steps"),
        description: text("slow 从 1 走到 nums[1]=3；fast 从 1 先到 3，再到 nums[3]=2。", "slow moves from 1 to nums[1]=3; fast moves from 1 to 3, then to nums[3]=2."),
        operation: text("slow=nums[1]=3; fast=nums[nums[1]]=2", "slow=nums[1]=3; fast=nums[nums[1]]=2"),
        decision: text("fast 每轮走两条边，用来保证如果有环，迟早会追上 slow。", "fast walks two edges per round, guaranteeing it eventually catches slow inside a cycle."),
        delta: text("slow=3，fast=2，还未相遇。", "slow=3, fast=2; they have not met yet."),
        array: cells(["0:1", "1:3", "2:4", "3:2", "4:2"], [2, 3], [1]),
        pointers: [{ index: 3, label: "slow" }, { index: 2, label: "fast" }],
        graph: {
          nodes: [{ id: "0", state: "done" }, { id: "1", state: "done" }, { id: "2", state: "active" }, { id: "3", state: "candidate" }, { id: "4" }],
          edges: [{ from: "1", to: "3", state: "done" }, { from: "3", to: "2", state: "active" }, { from: "2", to: "4" }, { from: "4", to: "2" }],
          frontier: ["slow=3", "fast=2"],
        },
        variables: [{ name: "slow", value: "3", changed: true }, { name: "fast", value: "2", changed: true }],
      },
      {
        title: text("第二次移动：在环内相遇", "Second move: meet inside the cycle"),
        description: text("slow 从 3 走到 2；fast 从 2 走到 4 再走到 2。两者在节点 2 相遇。", "slow moves from 3 to 2; fast moves from 2 to 4 and then to 2. They meet at node 2."),
        operation: text("slow=nums[3]=2; fast=nums[nums[2]]=2", "slow=nums[3]=2; fast=nums[nums[2]]=2"),
        decision: text("相遇只说明已经进入环，不一定说明这个点就是入口；本例刚好相遇点也是 2。", "Meeting proves we are inside the cycle; the meeting point is not always the entry, though in this sample it is 2."),
        delta: text("slow == fast == 2，第一阶段结束。", "slow == fast == 2; phase one ends."),
        array: cells(["0:1", "1:3", "2:4", "3:2", "4:2"], [2], [1, 3, 4]),
        pointers: [{ index: 2, label: "slow/fast" }],
        graph: {
          nodes: [{ id: "0", state: "done" }, { id: "1", state: "done" }, { id: "2", state: "active" }, { id: "3", state: "done" }, { id: "4", state: "done" }],
          edges: [{ from: "1", to: "3", state: "done" }, { from: "3", to: "2", state: "done" }, { from: "2", to: "4", state: "done" }, { from: "4", to: "2", state: "done" }],
          frontier: ["meet=2"],
        },
        variables: [{ name: "slow", value: "2", changed: true }, { name: "fast", value: "2", changed: true }],
      },
      {
        title: text("重置 slow 到起点", "Reset slow to the start"),
        description: text("把 slow 放回 nums[0]=1，fast 留在相遇点 2。接下来两个指针都每次走一步。", "Put slow back at nums[0]=1 and leave fast at the meeting point 2. Now both move one step at a time."),
        operation: text("slow = nums[0]; fast stays at 2", "slow = nums[0]; fast stays at 2"),
        decision: text("Floyd 定理保证：从起点和相遇点同步走，会在环入口相遇。", "Floyd's theorem guarantees that walking from the start and the meeting point together meets at the cycle entry."),
        delta: text("slow=1，fast=2。", "slow=1, fast=2."),
        array: cells(["0:1", "1:3", "2:4", "3:2", "4:2"], [1, 2]),
        pointers: [{ index: 1, label: "slow" }, { index: 2, label: "fast" }],
        graph: {
          nodes: [{ id: "0", state: "done" }, { id: "1", state: "active" }, { id: "2", state: "candidate" }, { id: "3" }, { id: "4" }],
          edges: mappingEdges,
          frontier: ["slow=1", "fast=2"],
        },
        variables: [{ name: "slow", value: "1", changed: true }, { name: "fast", value: "2" }],
      },
      {
        title: text("同步前进直到入口", "Walk together to the entry"),
        description: text("第一步 slow 走到 3，fast 走到 4；第二步 slow 走到 2，fast 也走到 2。相遇点就是重复数字。", "First slow moves to 3 and fast to 4; then slow moves to 2 and fast also moves to 2. That meeting point is the duplicate."),
        operation: text("slow=nums[3]=2; fast=nums[4]=2", "slow=nums[3]=2; fast=nums[4]=2"),
        decision: text("环入口对应被多个位置指向的值，也就是重复值。", "The cycle entry is the value pointed to from multiple positions, which is the duplicate."),
        delta: text("返回 2。", "Return 2."),
        array: cells(["0:1", "1:3", "2:4", "3:2", "4:2"], [2], [1, 3, 4]),
        pointers: [{ index: 2, label: "slow/fast" }],
        graph: {
          nodes: [{ id: "0", state: "done" }, { id: "1", state: "done" }, { id: "2", state: "active" }, { id: "3", state: "done" }, { id: "4", state: "done" }],
          edges: [{ from: "0", to: "1", state: "done" }, { from: "1", to: "3", state: "done" }, { from: "3", to: "2", state: "done" }, { from: "2", to: "4" }, { from: "4", to: "2", state: "done" }],
          frontier: ["entry=2"],
        },
        variables: [{ name: "duplicate", value: "2", changed: true }],
        result: "answer = 2",
      },
    ],
    "[1,3,4,2,2]",
  );
}

function groupAnagramsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "hashing",
    "hash",
    text("异位词签名分组", "Anagram Signature Grouping"),
    text("把每个单词转成稳定签名，签名相同就进入同一桶。", "Convert each word to a stable signature; equal signatures share a bucket."),
    text("哈希键必须只保留字母组成，不保留原始顺序。", "The hash key must preserve letter multiset, not original order."),
    "O(total chars * alphabet or sort cost)",
    [
      {
        title: text("为 eat 建签名", "Build signature for eat"),
        description: text("排序或计数后得到 aet，作为哈希键。", "Sorting or counting yields aet as the hash key."),
        operation: text("key = sort('eat') = 'aet'", "key = sort('eat') = 'aet'"),
        decision: text("桶不存在就新建。", "Create the bucket if it does not exist."),
        delta: text("aet -> [eat]。", "aet -> [eat]."),
        array: cells(["eat", "tea", "tan", "ate", "nat", "bat"], [0]),
        hashRows: [{ key: "aet", value: "[eat]", state: "active" }],
      },
      {
        title: text("tea 命中同一桶", "tea hits the same bucket"),
        description: text("tea 的签名也是 aet，所以它和 eat 是异位词。", "tea also has signature aet, so it is an anagram of eat."),
        operation: text("map['aet'].push('tea')", "map['aet'].push('tea')"),
        decision: text("同签名意味着字符计数完全相同。", "Same signature means identical character counts."),
        delta: text("aet 桶扩展为 [eat, tea]。", "The aet bucket becomes [eat, tea]."),
        array: cells(["eat", "tea", "tan", "ate", "nat", "bat"], [1], [0]),
        hashRows: [{ key: "aet", value: "[eat, tea]", state: "match" }],
      },
      {
        title: text("输出所有桶", "Return all buckets"),
        description: text("每个哈希桶就是一个异位词分组。", "Each hash bucket is one anagram group."),
        operation: text("return Object.values(map)", "return Object.values(map)"),
        decision: text("桶之间签名不同，不能合并。", "Buckets with different signatures cannot merge."),
        delta: text("得到 3 个分组。", "Produce 3 groups."),
        hashRows: [
          { key: "aet", value: "[eat, tea, ate]", state: "match" },
          { key: "ant", value: "[tan, nat]" },
          { key: "abt", value: "[bat]" },
        ],
        result: "[[eat,tea,ate],[tan,nat],[bat]]",
      },
    ],
    '["eat","tea","tan","ate","nat","bat"]',
  );
}

function mergeIntervalsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "arrays",
    "scan",
    text("排序后合并区间", "Sort Then Merge Intervals"),
    text("按左端点排序后，只需要比较当前区间和答案末尾。", "After sorting by start, only compare the current interval with the last answer interval."),
    text("答案数组里最后一个区间始终是已处理前缀的最右合并结果。", "The last answer interval is always the rightmost merged interval for the processed prefix."),
    "O(n log n) time / O(n) space",
    [
      {
        title: text("按左端点排序", "Sort by start"),
        description: text("排序把可能重叠的区间放到相邻位置。", "Sorting places possibly overlapping intervals next to each other."),
        operation: text("intervals.sort by start", "intervals.sort by start"),
        decision: text("只有相邻比较才足够。", "Adjacent comparison becomes sufficient."),
        delta: text("答案先放入 [1,3]。", "Put [1,3] into the answer."),
        array: cells(["[1,3]", "[2,6]", "[8,10]", "[15,18]"], [0]),
        result: "ans = [[1,3]]",
      },
      {
        title: text("[2,6] 与末尾重叠", "[2,6] overlaps the tail"),
        description: text("2 <= 3，说明当前区间可以并入答案末尾。", "2 <= 3, so the current interval merges into the answer tail."),
        operation: text("tail.end = max(3, 6)", "tail.end = max(3, 6)"),
        decision: text("当前左端点没有越过末尾右端点。", "The current start does not pass the tail end."),
        delta: text("[1,3] 扩展为 [1,6]。", "[1,3] expands to [1,6]."),
        array: cells(["[1,3]", "[2,6]", "[8,10]", "[15,18]"], [1], [0]),
        result: "ans = [[1,6]]",
      },
      {
        title: text("遇到不重叠区间", "Meet a disjoint interval"),
        description: text("8 > 6，当前区间必须开启新的答案段。", "8 > 6, so the current interval must start a new answer segment."),
        operation: text("ans.push([8,10])", "ans.push([8,10])"),
        decision: text("和末尾已经没有交集。", "It no longer intersects the tail."),
        delta: text("答案增加一个新区间。", "A new interval is appended."),
        array: cells(["[1,6]", "[8,10]", "[15,18]"], [1], [0]),
        result: "ans = [[1,6],[8,10]]",
      },
    ],
    "[[1,3],[2,6],[8,10],[15,18]]",
  );
}

function lruCacheCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "arrays",
    "design",
    text("LRU 哈希表 + 双向链表", "LRU Map + Doubly Linked List"),
    text("哈希表 O(1) 定位节点，链表维护最近使用顺序。", "A map locates nodes in O(1); a list maintains recency order."),
    text("每次 get/put 后，map 和链表必须描述同一组节点。", "After every get/put, map and list must describe the same nodes."),
    "O(1) per operation / O(capacity) space",
    [
      {
        title: text("put(1,1)", "put(1,1)"),
        description: text("新 key 写入哈希表，并插到最近使用端。", "Insert the new key into the map and move it to the most-recent side."),
        operation: text("map[1]=node; insert front", "map[1]=node; insert front"),
        decision: text("容量还没满，不需要淘汰。", "Capacity is not full, so no eviction is needed."),
        delta: text("链表为 head -> 1 -> tail。", "The list is head -> 1 -> tail."),
        array: cells(["head", "1", "tail"], [1]),
        hashRows: [{ key: "1", value: "node(1)", state: "active" }],
        variables: [{ name: "capacity", value: "2" }, { name: "size", value: "1", changed: true }],
      },
      {
        title: text("get(1) 提升最近性", "get(1) refreshes recency"),
        description: text("命中 key=1 后，不只返回值，还要把节点移动到最近端。", "After hitting key=1, return the value and move the node to the most-recent side."),
        operation: text("remove(1); insert front", "remove(1); insert front"),
        decision: text("最近访问的节点最后被淘汰。", "The most recently used node should be evicted last."),
        delta: text("key=1 仍在 map 中，位置更新。", "key=1 remains in the map and changes position."),
        array: cells(["head", "1", "2", "tail"], [1], [2]),
        hashRows: [{ key: "1", value: "value=1", state: "match" }, { key: "2", value: "value=2" }],
        result: "return 1",
      },
      {
        title: text("put(3,3) 触发淘汰", "put(3,3) evicts the least recent"),
        description: text("容量满了，淘汰 tail 前面的最久未使用节点。", "Capacity is full, so evict the node just before tail."),
        operation: text("evict LRU=2; insert 3", "evict LRU=2; insert 3"),
        decision: text("2 是最久没有被访问的节点。", "2 is the least recently used node."),
        delta: text("map 删除 2，新增 3。", "Remove 2 from the map and add 3."),
        array: cells(["head", "3", "1", "tail"], [1], [2]),
        hashRows: [{ key: "1", value: "node" }, { key: "3", value: "node", state: "active" }],
        result: "cache keys = [1,3]",
      },
    ],
    "capacity=2; put(1,1); put(2,2); get(1); put(3,3)",
  );
}

function alienDictionaryCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "topological-sort",
    "topological",
    text("外星词典拓扑排序", "Alien Dictionary Topological Sort"),
    text("只比较相邻单词的第一个不同字符，把它转成有向边。", "Compare adjacent words at their first differing character and turn it into a directed edge."),
    text("入度为 0 的字母才可以输出；输出一个字母后再释放它指向的后继。", "Only zero-indegree letters can be emitted; emitting one letter releases its successors."),
    "O(total letters + edges)",
    [
      {
        title: text("比较 wrt 和 wrf", "Compare wrt and wrf"),
        description: text("两个单词前两位相同，第一次不同是 t 和 f，所以 t 必须排在 f 前面。", "The first two letters match; the first difference is t versus f, so t must come before f."),
        operation: text("add edge t -> f", "add edge t -> f"),
        decision: text("只用第一个不同字符，后续字符不提供顺序信息。", "Only the first differing character gives order information."),
        delta: text("f 的入度加 1。", "indegree[f] increases by 1."),
        array: cells(["wrt", "wrf", "er", "ett", "rftt"], [0, 1]),
        topo: {
          nodes: [
            { id: "w", indegree: "0" },
            { id: "e", indegree: "0" },
            { id: "r", indegree: "0" },
            { id: "t", indegree: "0", state: "active" },
            { id: "f", indegree: "1", state: "candidate" },
          ],
          edges: [{ from: "t", to: "f", state: "active" }],
          queue: [],
          order: [],
        },
      },
      {
        title: text("继续比较相邻词", "Compare the remaining neighbors"),
        description: text("wrf/er 给出 w -> e，er/ett 给出 r -> t，ett/rftt 给出 e -> r。", "wrf/er gives w -> e, er/ett gives r -> t, and ett/rftt gives e -> r."),
        operation: text("add w->e, r->t, e->r", "add w->e, r->t, e->r"),
        decision: text("每对相邻词只贡献第一个不同字符形成的边。", "Each adjacent pair contributes only the edge from its first differing character."),
        delta: text("得到约束链 w -> e -> r -> t -> f。", "The constraint chain becomes w -> e -> r -> t -> f."),
        array: cells(["wrt", "wrf", "er", "ett", "rftt"], [], [0, 1, 2, 3, 4]),
        topo: {
          nodes: [
            { id: "w", indegree: "0", state: "active" },
            { id: "e", indegree: "1", state: "candidate" },
            { id: "r", indegree: "1", state: "candidate" },
            { id: "t", indegree: "1", state: "candidate" },
            { id: "f", indegree: "1", state: "candidate" },
          ],
          edges: [{ from: "w", to: "e", state: "active" }, { from: "e", to: "r", state: "active" }, { from: "r", to: "t", state: "active" }, { from: "t", to: "f", state: "active" }],
          queue: [],
          order: [],
        },
      },
      {
        title: text("找到第一个可输出字母", "Find the first emit-ready letter"),
        description: text("只有 w 的入度是 0，说明它没有任何还未满足的前置字母。", "Only w has indegree 0, so it has no remaining prerequisite letter."),
        operation: text("queue = [w]", "queue = [w]"),
        decision: text("e/r/t/f 都还在等待前驱。", "e/r/t/f are still waiting for predecessors."),
        delta: text("队列开始为 [w]。", "The queue starts as [w]."),
        topo: {
          nodes: [
            { id: "w", indegree: "0", state: "active" },
            { id: "e", indegree: "1" },
            { id: "r", indegree: "1" },
            { id: "t", indegree: "1" },
            { id: "f", indegree: "1" },
          ],
          edges: [{ from: "w", to: "e" }, { from: "e", to: "r" }, { from: "r", to: "t" }, { from: "t", to: "f" }],
          queue: ["w"],
          order: [],
        },
      },
      {
        title: text("弹出 w，释放 e", "Pop w and release e"),
        description: text("输出 w 后，w -> e 这条约束完成，e 的入度从 1 变成 0。", "After emitting w, the constraint w -> e is satisfied and e's indegree drops from 1 to 0."),
        operation: text("pop w; indegree[e]--", "pop w; indegree[e]--"),
        decision: text("入度变 0 才能成为下一个候选。", "A node becomes a candidate only when indegree reaches 0."),
        delta: text("order = w，queue = [e]。", "order = w, queue = [e]."),
        topo: {
          nodes: [
            { id: "w", indegree: "0", state: "done" },
            { id: "e", indegree: "0", state: "active" },
            { id: "r", indegree: "1" },
            { id: "t", indegree: "1" },
            { id: "f", indegree: "1" },
          ],
          edges: [{ from: "w", to: "e", state: "done" }, { from: "e", to: "r" }, { from: "r", to: "t" }, { from: "t", to: "f" }],
          current: "w",
          released: [{ node: "e", before: "1", after: "0", state: "done" }],
          queue: ["e"],
          order: ["w"],
        },
      },
      {
        title: text("弹出 e，释放 r", "Pop e and release r"),
        description: text("同样处理 e -> r，r 的入度归零后进入队列。", "Process e -> r the same way; r enters the queue when its indegree reaches zero."),
        operation: text("pop e; indegree[r]--", "pop e; indegree[r]--"),
        decision: text("r 的所有前置条件现在都满足了。", "All prerequisites of r are now satisfied."),
        delta: text("order = we，queue = [r]。", "order = we, queue = [r]."),
        topo: {
          nodes: [
            { id: "w", indegree: "0", state: "done" },
            { id: "e", indegree: "0", state: "done" },
            { id: "r", indegree: "0", state: "active" },
            { id: "t", indegree: "1" },
            { id: "f", indegree: "1" },
          ],
          edges: [{ from: "w", to: "e", state: "done" }, { from: "e", to: "r", state: "done" }, { from: "r", to: "t" }, { from: "t", to: "f" }],
          current: "e",
          released: [{ node: "r", before: "1", after: "0", state: "done" }],
          queue: ["r"],
          order: ["w", "e"],
        },
      },
      {
        title: text("弹出 r，释放 t", "Pop r and release t"),
        description: text("r 输出后，t 不再有未满足前置字母。", "After r is emitted, t has no remaining prerequisite letter."),
        operation: text("pop r; indegree[t]--", "pop r; indegree[t]--"),
        decision: text("t 的入度从 1 降到 0。", "t's indegree drops from 1 to 0."),
        delta: text("order = wer，queue = [t]。", "order = wer, queue = [t]."),
        topo: {
          nodes: [
            { id: "w", indegree: "0", state: "done" },
            { id: "e", indegree: "0", state: "done" },
            { id: "r", indegree: "0", state: "done" },
            { id: "t", indegree: "0", state: "active" },
            { id: "f", indegree: "1" },
          ],
          edges: [{ from: "w", to: "e", state: "done" }, { from: "e", to: "r", state: "done" }, { from: "r", to: "t", state: "done" }, { from: "t", to: "f" }],
          current: "r",
          released: [{ node: "t", before: "1", after: "0", state: "done" }],
          queue: ["t"],
          order: ["w", "e", "r"],
        },
      },
      {
        title: text("弹出 t，释放 f", "Pop t and release f"),
        description: text("最后一条约束 t -> f 完成，f 入队。", "The final constraint t -> f is satisfied, so f enters the queue."),
        operation: text("pop t; indegree[f]--", "pop t; indegree[f]--"),
        decision: text("f 现在可以成为最后一个输出字母。", "f can now be the final emitted letter."),
        delta: text("order = wert，queue = [f]。", "order = wert, queue = [f]."),
        topo: {
          nodes: [
            { id: "w", indegree: "0", state: "done" },
            { id: "e", indegree: "0", state: "done" },
            { id: "r", indegree: "0", state: "done" },
            { id: "t", indegree: "0", state: "done" },
            { id: "f", indegree: "0", state: "active" },
          ],
          edges: [{ from: "w", to: "e", state: "done" }, { from: "e", to: "r", state: "done" }, { from: "r", to: "t", state: "done" }, { from: "t", to: "f", state: "done" }],
          current: "t",
          released: [{ node: "f", before: "1", after: "0", state: "done" }],
          queue: ["f"],
          order: ["w", "e", "r", "t"],
        },
      },
      {
        title: text("输出完整顺序", "Emit the complete order"),
        description: text("所有字母都进入输出序列，说明没有环，得到一个合法字母表顺序。", "Every letter enters the order, so there is no cycle and the alphabet order is valid."),
        operation: text("return order.join('')", "return order.join('')"),
        decision: text("输出数量等于不同字母数量。", "The number of emitted letters equals the number of unique letters."),
        delta: text("返回 wertf。", "Return wertf."),
        topo: {
          nodes: [
            { id: "w", indegree: "0", state: "done" },
            { id: "e", indegree: "0", state: "done" },
            { id: "r", indegree: "0", state: "done" },
            { id: "t", indegree: "0", state: "done" },
            { id: "f", indegree: "0", state: "done" },
          ],
          edges: [{ from: "w", to: "e", state: "done" }, { from: "e", to: "r", state: "done" }, { from: "r", to: "t", state: "done" }, { from: "t", to: "f", state: "done" }],
          queue: [],
          order: ["w", "e", "r", "t", "f"],
        },
        result: "order = wertf",
      },
    ],
    '["wrt","wrf","er","ett","rftt"]',
  );
}

function twoCarParkingLotCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "graph-search",
    "grid",
    text("双车状态 BFS", "Two-car State BFS"),
    text("一个 BFS 状态同时包含两辆车的位置，扩展时检查碰撞和障碍。", "A BFS state contains both car positions; expansion checks collisions and obstacles."),
    text("visited 要记录两辆车的位置组合，而不是只记录单个格子。", "visited records the pair of car positions, not just individual cells."),
    "O(states * moves)",
    [
      {
        title: text("起点状态入队", "Enqueue the start state"),
        description: text("两辆车的位置组合是搜索节点。", "The pair of car positions is the search node."),
        operation: text("queue.push((A0, B0))", "queue.push((A0, B0))"),
        decision: text("同一辆车单独到过某格并不代表组合状态已访问。", "A single car visiting a cell does not mean the combined state was visited."),
        delta: text("visited 增加一个二元状态。", "visited adds one paired state."),
        grid: [
          [{ value: "A", state: "active" }, { value: "." }, { value: "#" }],
          [{ value: "." }, { value: "B", state: "active" }, { value: "T" }],
        ],
        queue: ["A(0,0),B(1,1)"],
      },
      {
        title: text("同时尝试移动", "Try synchronized moves"),
        description: text("枚举动作后，过滤撞墙、撞障碍或两车重叠的状态。", "Enumerate moves and filter wall hits, obstacles, or overlapping cars."),
        operation: text("for move in directions", "for move in directions"),
        decision: text("非法组合不能入队。", "Invalid paired states are not enqueued."),
        delta: text("只保留可达且未访问的组合。", "Keep only reachable unvisited pairs."),
        grid: [
          [{ value: "." }, { value: "A", state: "candidate" }, { value: "#" }],
          [{ value: "." }, { value: "B", state: "active" }, { value: "T" }],
        ],
        queue: ["A(0,1),B(1,1)"],
      },
      {
        title: text("按层得到最短步数", "Layer count gives shortest moves"),
        description: text("BFS 第一次到达目标组合时，层数就是最少同步移动次数。", "The first target paired state reached by BFS gives the fewest synchronized moves."),
        operation: text("if state == target return depth", "if state == target return depth"),
        decision: text("队列按层扩展保证最短。", "Level-order expansion guarantees shortest distance."),
        delta: text("返回当前 depth。", "Return the current depth."),
        result: "minimum moves = depth",
      },
    ],
    "grid with two cars and targets",
  );
}

function offlineDsuCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "graph-search",
    "graph",
    text("离线 DSU 阈值扫描", "Offline DSU Threshold Sweep"),
    text("把边和查询按阈值排序，回答查询前先合并所有允许的边。", "Sort edges and queries by threshold; before each query, union all edges currently allowed."),
    text("处理某个查询时，DSU 中只包含权重不超过该查询阈值的边。", "When answering a query, DSU contains exactly edges whose weight is within that query threshold."),
    "O((E + Q) log(E + Q)) time",
    [
      {
        title: text("按权重和阈值排序", "Sort edges and queries"),
        description: text("离线处理让边指针只向前走，不需要为每个查询重新建图。", "Offline processing lets the edge pointer move only forward instead of rebuilding the graph per query."),
        operation: text("sort(edges), sort(queries)", "sort(edges), sort(queries)"),
        decision: text("查询阈值越大，可用边集合只会增加。", "As query limits grow, the usable edge set only grows."),
        delta: text("edgePtr 初始化为 0。", "edgePtr starts at 0."),
        variables: [{ name: "limit", value: "1" }, { name: "edgePtr", value: "0" }],
        graph: {
          nodes: [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }],
          edges: [{ from: "2", to: "3", label: "1", state: "candidate" }, { from: "3", to: "4", label: "1", state: "candidate" }, { from: "1", to: "2", label: "100", state: "muted" }],
        },
      },
      {
        title: text("合并当前阈值允许的边", "Union edges allowed by the current limit"),
        description: text("权重为 1 的两条边都可以加入 DSU。", "Both edges of weight 1 can be added to DSU."),
        operation: text("union(2,3); union(3,4)", "union(2,3); union(3,4)"),
        decision: text("edge.weight <= query.limit。", "edge.weight <= query.limit."),
        delta: text("2、3、4 变成一个连通块。", "2, 3, and 4 become one component."),
        dsu: [
          { node: "1", parent: "1", state: "muted" },
          { node: "2", parent: "2", state: "done" },
          { node: "3", parent: "2", state: "done" },
          { node: "4", parent: "2", state: "done" },
        ],
        graph: {
          nodes: [{ id: "1", state: "muted" }, { id: "2", state: "done" }, { id: "3", state: "done" }, { id: "4", state: "done" }],
          edges: [{ from: "2", to: "3", label: "1", state: "done" }, { from: "3", to: "4", label: "1", state: "done" }],
        },
      },
      {
        title: text("回答查询", "Answer the query"),
        description: text("只需要比较两个端点当前根节点是否相同。", "Only compare whether the two endpoints currently have the same root."),
        operation: text("find(1) == find(4)", "find(1) == find(4)"),
        decision: text("1 还没有任何允许边连接到连通块。", "Node 1 has no allowed edge into the component yet."),
        delta: text("本查询答案为 false。", "This query answer is false."),
        dsu: [
          { node: "1", parent: "1", state: "active" },
          { node: "2", parent: "2" },
          { node: "3", parent: "2" },
          { node: "4", parent: "2", state: "active" },
        ],
        result: "connected = false",
      },
    ],
    "n=4; edges=(2,3,1),(3,4,1),(1,2,100); query=(1,4,1)",
  );
}

function heapTopKCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "heap",
    "heap",
    text("固定大小小根堆", "Fixed-size Min Heap"),
    text("堆里只保留当前最大的 k 个数，堆顶就是这 k 个里的最小值。", "Keep only the current k largest values; the heap top is the smallest among them."),
    text("扫描结束后，小根堆堆顶就是第 k 大。", "After the scan, the min-heap top is the kth largest value."),
    "O(n log k) time / O(k) space",
    [
      {
        title: text("先填满 k 个候选", "Fill k candidates"),
        description: text("前 k 个数直接入堆。", "Push the first k values directly."),
        operation: text("push 3, push 2", "push 3, push 2"),
        decision: text("堆大小还没有超过 k。", "The heap size has not exceeded k."),
        delta: text("heap=[2,3]。", "heap=[2,3]."),
        array: cells([3, 2, 1, 5, 6, 4], [0, 1]),
        queue: ["2", "3"],
      },
      {
        title: text("遇到更大值替换堆顶", "Replace top with a larger value"),
        description: text("5 比堆顶 2 大，说明 2 不可能再是前 k 大。", "5 is larger than heap top 2, so 2 cannot remain in the top k."),
        operation: text("pop 2; push 5", "pop 2; push 5"),
        decision: text("只保留最大的 k 个候选。", "Keep only the largest k candidates."),
        delta: text("heap=[3,5]。", "heap=[3,5]."),
        array: cells([3, 2, 1, 5, 6, 4], [3], [0, 1, 2]),
        queue: ["3", "5"],
      },
      {
        title: text("扫描结束读堆顶", "Read heap top after scan"),
        description: text("堆中是两个最大值 [5,6]，堆顶 5 是第二大。", "The heap contains the two largest values [5,6], so top 5 is the second largest."),
        operation: text("return heap.peek()", "return heap.peek()"),
        decision: text("固定大小堆已经排除了所有更小元素。", "The fixed-size heap has discarded all smaller values."),
        delta: text("答案为 5。", "The answer is 5."),
        array: cells([3, 2, 1, 5, 6, 4], [], [0, 1, 2, 3, 4, 5]),
        queue: ["5", "6"],
        result: "answer = 5",
      },
    ],
    "[3,2,1,5,6,4]\nk=2",
  );
}

function curatedVisualization(problem: VisualProblem): AlgorithmVisualization | null {
  if (problem.slug === "single-number") return singleNumberCurated(problem);
  if (problem.slug === "add-two-numbers") return addTwoNumbersCurated(problem);
  if (problem.slug === "valid-parentheses") return validParenthesesCurated(problem);
  if (problem.slug === "maximum-subarray") return maximumSubarrayCurated(problem);
  if (problem.slug === "climbing-stairs") return climbingStairsCurated(problem);
  if (problem.slug === "container-with-most-water") return containerWaterCurated(problem);
  if (problem.slug === "find-the-duplicate-number") return findDuplicateCurated(problem);
  if (problem.slug === "group-anagrams") return groupAnagramsCurated(problem);
  if (problem.slug === "merge-intervals") return mergeIntervalsCurated(problem);
  if (problem.slug === "lru-cache") return lruCacheCurated(problem);
  if (problem.slug === "alien-dictionary") return alienDictionaryCurated(problem);
  if (problem.slug === "two-car-parking-lot") return twoCarParkingLotCurated(problem);
  if (problem.slug.includes("threshold") || hasAnyTag(problem, ["DSU", "Union Find", "Offline"])) return offlineDsuCurated(problem);
  if (problem.slug.includes("kth-largest") || problem.slug.includes("top-k")) return heapTopKCurated(problem);
  return null;
}

function selectTemplate(problem: VisualProblem): TemplateKey {
  if (hasTag(problem, "KNN")) return "ai-knn";
  if (hasTag(problem, "KMeans")) return "ai-kmeans";
  if (hasAnyTag(problem, ["MHA", "Deep Learning"])) return "ai-attention";
  if (hasTag(problem, "Softmax")) return "ai-softmax";
  if (hasAnyTag(problem, ["AI", "ML", "Logistic Regression"])) return "ai-logistic";
  if (hasTag(problem, "Topological Sort")) return "topological";
  if (hasTag(problem, "Backtracking")) return "backtracking";
  if (hasTag(problem, "Design") || hasTag(problem, "Trie") || problem.slug.includes("cache")) return "design";
  if (hasTag(problem, "Linked List")) return "linked-list";
  if (hasTag(problem, "Monotonic Stack") || hasTag(problem, "Monotonic Queue")) return "monotonic";
  if (hasTag(problem, "Sliding Window")) return "window";
  if (hasTag(problem, "Prefix Sum") || hasTag(problem, "Prefix Product")) return "prefix";
  if (hasTag(problem, "Binary Search")) return "binary";
  if (hasAnyTag(problem, ["Graph", "Breadth-First Search"]) && !hasTag(problem, "Tree")) return "graph";
  if (hasTag(problem, "Tree") || hasTag(problem, "Binary Tree") || hasTag(problem, "Binary Search Tree")) return "tree";
  if (hasTag(problem, "Matrix")) return "matrix";
  if (hasTag(problem, "Stack")) return "stack";
  if (hasTag(problem, "Heap") || hasTag(problem, "Two Heaps")) return "heap";
  if (hasTag(problem, "Dynamic Programming") && hasAnyTag(problem, ["String", "Knapsack"])) return "dp-string";
  if (hasTag(problem, "Dynamic Programming") && hasAnyTag(problem, ["Matrix", "Array"])) return "dp-grid";
  if (hasTag(problem, "Dynamic Programming")) return "dp-linear";
  if (hasTag(problem, "Greedy")) return "greedy";
  if (hasAnyTag(problem, ["Sorting", "Merge Sort", "Bucket Sort"])) return "sorting";
  if (hasTag(problem, "Bit Manipulation")) return "bit";
  if (hasTag(problem, "Hash Table")) return "hash";
  if (hasTag(problem, "Two Pointers")) return "two-pointers";
  return "scan";
}

function templateVisualization(problem: VisualProblem): AlgorithmVisualization {
  const key = selectTemplate(problem);
  if (key === "prefix") return prefixTemplate(problem);
  if (key === "two-pointers") return twoPointerTemplate(problem);
  if (key === "linked-list") return linkedListTemplate(problem);
  if (key === "window") return windowTemplate(problem);
  if (key === "binary") return binaryTemplate(problem);
  if (key === "matrix") return matrixTemplate(problem);
  if (key === "stack") return stackTemplate(problem);
  if (key === "monotonic") return monotonicTemplate(problem);
  if (key === "tree") return treeTemplate(problem);
  if (key === "graph") return graphTemplate(problem);
  if (key === "topological") return topologicalTemplate(problem);
  if (key === "backtracking") return backtrackingTemplate(problem);
  if (key === "dp-linear") return dpLinearTemplate(problem);
  if (key === "dp-grid" || key === "dp-string") return dpGridTemplate(problem);
  if (key === "greedy") return greedyTemplate(problem);
  if (key === "heap") return heapTemplate(problem);
  if (key === "sorting") return sortingTemplate(problem);
  if (key === "bit") return bitTemplate(problem);
  if (key === "design") return designTemplate(problem);
  if (key.startsWith("ai-")) return aiTemplate(problem, key);
  if (key === "hash") return hashTemplate(problem);
  return scanTemplate(problem);
}

export const VISUALIZATION_SLUGS = Object.freeze(Object.keys(DEMO_FACTORIES));

export function hasAlgorithmVisualization(problem?: VisualProblem | null): boolean {
  return Boolean(problem);
}

export function getAlgorithmVisualization(problem?: VisualProblem | null): AlgorithmVisualization | null {
  if (!problem) return null;
  const demo = DEMO_FACTORIES[problem.slug]?.();
  return externalVisualization(problem)
    ?? (demo ? { ...demo, source: "curated", fitLabel: text("题目定制", "Problem-specific") } : null)
    ?? curatedVisualization(problem)
    ?? templateVisualization(problem);
}
