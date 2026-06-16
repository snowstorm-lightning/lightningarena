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
  note?: string | LocalizedString;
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

function bitRow(label: string, value: string, bits: string, changedBits: number[] = [], state?: VisualCell["state"], note?: string | LocalizedString): VisualBitRow {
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
        title: text("写入 3", "Write 3"),
        description: text("read=3 读到非零值 3，把它写到 write=1。", "read=3 sees non-zero 3, so write it at write=1."),
        array: cells([1, 3, 0, 3, 12], [3], [0, 1]),
        pointers: [{ index: 3, label: "read" }, { index: 2, label: "next write" }],
      },
      {
        title: text("写入 12", "Write 12"),
        description: text("read=4 读到 12，写到 write=2，非零前缀变成 [1,3,12]。", "read=4 sees 12 and writes it at write=2; the non-zero prefix becomes [1,3,12]."),
        array: cells([1, 3, 12, 3, 12], [4], [0, 1, 2]),
        pointers: [{ index: 4, label: "read" }, { index: 3, label: "next write" }],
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
        pointers: [{ index: 0, label: "L" }, { index: 2, label: "M" }],
        variables: [{ name: "right before", value: "4 (exclusive)" }, { name: "right after", value: "2 (exclusive)", changed: true }],
      },
      {
        title: text("检查 mid=1", "Check mid=1"),
        description: text("nums[1] = 3 >= 2，继续收缩右边界。", "nums[1] = 3 >= 2, so keep shrinking the right boundary."),
        array: cells([1, 3, 5, 6], [1], [2, 3]),
        pointers: [{ index: 0, label: "L" }, { index: 1, label: "M" }],
        variables: [{ name: "right before", value: "2 (exclusive)" }, { name: "right after", value: "1 (exclusive)", changed: true }],
      },
      {
        title: text("检查 mid=0", "Check mid=0"),
        description: text("nums[0] = 1 < 2，答案在右侧，left = 1。", "nums[0] = 1 < 2, so the answer is on the right; set left = 1."),
        array: cells([1, 3, 5, 6], [0], [2, 3]),
        pointers: [{ index: 0, label: "M" }],
        variables: [{ name: "left before", value: "0" }, { name: "left after", value: "1", changed: true }, { name: "right", value: "1 (exclusive)" }],
      },
      {
        title: text("区间为空", "Range is empty"),
        description: text("left == right == 1，插入位置就是 1。", "left == right == 1, so the insert position is 1."),
        array: cells([1, 3, 5, 6], [], [0, 1, 2, 3]),
        pointers: [{ index: 1, label: "insert" }],
        variables: [{ name: "left", value: "1" }, { name: "right", value: "1" }],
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
    input: fallbackInput,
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
    input: fallbackInput,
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
    "([])",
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
      text("缩放只影响 softmax 前的分数，value 加权使用归一化概率。", "Scaling affects pre-softmax scores; value weighting uses normalized probabilities."),
      "O(tokens * dim)",
      [
        { title: text("点积打分", "Dot-product scores"), description: text("query 和每个 key 做点积，并按维度缩放。", "Dot query with each key and scale by dimension."), array: cells(["0.71", "0.00"], [0]) },
        { title: text("softmax 归一化", "Normalize with softmax"), description: text("两个 key 的分数转成概率，概率和为 1。", "The two key scores become probabilities that sum to 1."), array: cells(["0.67", "0.33"], [0, 1]) },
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
        bitRows: [bitRow("acc", "0", "000", [], "active", text("没有未抵消的位", "no unpaired bits"))],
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
        delta: text("栈从 [\")\"] 变成 [\")\", \"]\"]，右侧是栈顶。", "The stack changes from [\")\"] to [\")\", \"]\"]; the right side is the top."),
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
    "([])",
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

function trappingRainWaterCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "two-pointers",
    "pointers",
    text("左右最高墙接水", "Two Walls Trap Water"),
    text("官方解法从两端向中间走，每次处理较低一侧。", "The official solution walks inward from both ends and processes the lower side."),
    text("较低一侧的可接水量只取决于这一侧已经见过的最高墙。", "The lower side's trapped water depends only on that side's running maximum."),
    "O(n) time / O(1) space",
    [
      {
        title: text("放置左右指针", "Place left and right"),
        description: text("样例 height=[0,1,0,2,1,0,1,3,2,1,2,1]。left/right 夹住还没结算的区间。", "For height=[0,1,0,2,1,0,1,3,2,1,2,1], left/right bound the unresolved region."),
        operation: text("left=0, right=11, leftMax=0, rightMax=0", "left=0, right=11, leftMax=0, rightMax=0"),
        decision: text("比较两端高度，较低端先结算。", "Compare both ends and settle the lower end first."),
        delta: text("还没有累加雨水。", "No water has been added yet."),
        array: cells([0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1], [0, 11]),
        pointers: [{ index: 0, label: "L" }, { index: 11, label: "R" }],
        variables: [{ name: "water", value: "0" }, { name: "leftMax", value: "0" }, { name: "rightMax", value: "0" }],
      },
      {
        title: text("处理左侧低墙", "Settle the lower left side"),
        description: text("height[left]=0 小于右侧 1，因此当前位置最多只能由 leftMax 决定。", "height[left]=0 is lower than the right side 1, so its water is decided by leftMax."),
        operation: text("leftMax=max(0,0); water += leftMax-height[0]", "leftMax=max(0,0); water += leftMax-height[0]"),
        decision: text("左侧最高墙还是 0，这格接不到水。", "The left maximum is still 0, so this slot traps no water."),
        delta: text("left 前进到 1。", "left moves to 1."),
        array: cells([0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1], [1, 11], [0]),
        pointers: [{ index: 1, label: "L" }, { index: 11, label: "R" }],
        variables: [{ name: "water", value: "0" }, { name: "leftMax", value: "0" }, { name: "rightMax", value: "0" }],
      },
      {
        title: text("右侧更低时处理右侧", "Settle right when it is lower"),
        description: text("当左侧高度 1 不小于右侧高度 1，代码走右侧分支，更新 rightMax。", "When the left height 1 is not lower than the right height 1, the code settles the right side and updates rightMax."),
        operation: text("rightMax=max(0,1); water += rightMax-height[11]", "rightMax=max(0,1); water += rightMax-height[11]"),
        decision: text("右端是新的右侧最高墙，也接不到水。", "The right end becomes the new right maximum and traps no water."),
        delta: text("right 前进到 10，rightMax=1。", "right moves to 10, rightMax=1."),
        array: cells([0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1], [1, 10], [0, 11]),
        pointers: [{ index: 1, label: "L" }, { index: 10, label: "R" }],
        variables: [{ name: "water", value: "0" }, { name: "leftMax", value: "0" }, { name: "rightMax", value: "1", changed: true }],
      },
      {
        title: text("低洼处累加差值", "Add water over a valley"),
        description: text("走到下标 2 时，左侧最高墙是 1，当前高度是 0，因此这格接 1 单位水。", "At index 2, leftMax is 1 and height is 0, so this slot traps 1 unit."),
        operation: text("water += 1 - height[2] = 1", "water += 1 - height[2] = 1"),
        decision: text("右侧仍有更高边界，所以左侧低洼可以安全结算。", "The right side still has a high boundary, so the left valley can be settled safely."),
        delta: text("water: 0 -> 1。", "water: 0 -> 1."),
        array: cells([0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1], [2, 10], [0, 1, 11]),
        pointers: [{ index: 2, label: "L" }, { index: 10, label: "R" }],
        variables: [{ name: "water", value: "1", changed: true }, { name: "leftMax", value: "1" }, { name: "rightMax", value: "1" }],
      },
      {
        title: text("持续结算直到相遇", "Continue until pointers meet"),
        description: text("每个位置只处理一次，所有低洼差值累加后得到总水量。", "Each position is processed once; all valley gaps add up to the total water."),
        operation: text("repeat lower-side settlement", "repeat lower-side settlement"),
        decision: text("不会回头，因为已处理格子的水量已经由较低侧最高墙确定。", "No backtracking is needed because settled slots are already determined by the lower-side maximum."),
        delta: text("最终 water=6。", "Final water=6."),
        array: cells([0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1], [], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
        variables: [{ name: "water", value: "6", changed: true }],
        result: "answer = 6",
      },
    ],
    "[0,1,0,2,1,0,1,3,2,1,2,1]",
  );
}

function productExceptSelfCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "prefix-sum",
    "scan",
    text("左右乘积两次扫描", "Left and Right Products"),
    text("不用除法，先写入左侧乘积，再从右往左补上右侧乘积。", "Without division, write left products first, then multiply right products from the right."),
    text("answer[i] 始终保存 i 左侧乘积，第二趟再乘上 i 右侧乘积。", "answer[i] first stores the product on the left of i, then receives the product on the right of i."),
    "O(n) time / O(1) extra space",
    [
      {
        title: text("准备答案数组", "Prepare the answer array"),
        description: text("样例 nums=[1,2,3,4]。初始 answer 全是 1，prefix 表示当前下标左侧乘积。", "For nums=[1,2,3,4], answer starts as all 1s and prefix is the product to the left of the current index."),
        operation: text("answer=[1,1,1,1], prefix=1", "answer=[1,1,1,1], prefix=1"),
        decision: text("下标 0 左侧没有数字，左侧乘积按 1 处理。", "Index 0 has no left numbers, so its left product is 1."),
        delta: text("开始从左到右扫描。", "Start the left-to-right scan."),
        array: cells([1, 2, 3, 4], [0]),
        variables: [{ name: "prefix", value: "1" }, { name: "answer", value: "[1,1,1,1]" }],
      },
      {
        title: text("写入左侧乘积", "Write left products"),
        description: text("处理到下标 2 前，prefix=1*2=2，所以 answer[2]=2。", "Before index 2, prefix=1*2=2, so answer[2]=2."),
        operation: text("answer[i]=prefix; prefix*=nums[i]", "answer[i]=prefix; prefix*=nums[i]"),
        decision: text("只记录左侧，不碰右侧，避免使用除法。", "Record only the left side and do not look at the right side yet."),
        delta: text("第一趟结束 answer=[1,1,2,6]。", "After the first pass, answer=[1,1,2,6]."),
        array: cells([1, 2, 3, 4], [2], [0, 1]),
        variables: [{ name: "prefix", value: "6", changed: true }, { name: "answer", value: "[1,1,2,6]", changed: true }],
      },
      {
        title: text("从右侧乘回去", "Multiply right products back"),
        description: text("suffix 表示当前下标右侧乘积。处理下标 1 时，suffix=3*4=12。", "suffix is the product to the right of the current index. At index 1, suffix=3*4=12."),
        operation: text("answer[1] *= suffix", "answer[1] *= suffix"),
        decision: text("answer[1] 原本是左侧乘积 1，乘上右侧乘积 12 就是不含 nums[1] 的总乘积。", "answer[1] was the left product 1; multiplying by right product 12 gives the product except nums[1]."),
        delta: text("answer[1]: 1 -> 12。", "answer[1]: 1 -> 12."),
        array: cells([1, 2, 3, 4], [1], [2, 3]),
        variables: [{ name: "suffix", value: "12" }, { name: "answer", value: "[1,12,8,6]", changed: true }],
      },
      {
        title: text("处理完所有位置", "Finish all indices"),
        description: text("每个位置都得到左侧乘积乘右侧乘积。", "Every index receives left product times right product."),
        operation: text("return answer", "return answer"),
        decision: text("即使数组里有 0，这种左右乘积也不需要特殊分支。", "Even with zeros, left/right products need no special division branch."),
        delta: text("答案是 [24,12,8,6]。", "The answer is [24,12,8,6]."),
        array: cells([1, 2, 3, 4], [], [0, 1, 2, 3]),
        variables: [{ name: "answer", value: "[24,12,8,6]", changed: true }],
        result: "[24,12,8,6]",
      },
    ],
    "[1,2,3,4]",
  );
}

function firstMissingPositiveCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "arrays",
    "pointers",
    text("原地归位找缺口", "In-place Placement Finds the Gap"),
    text("把值 x 尽量放到下标 x-1；整理后第一个错位处就是答案。", "Place value x at index x-1 when possible; the first mismatch after placement is the answer."),
    text("只有 1..n 的值有目标位置，其他值不会影响最小缺失正数。", "Only values in 1..n have target slots; other values cannot be the smallest missing positive."),
    "O(n) time / O(1) space",
    [
      {
        title: text("确定每个值的家", "Give each value a home slot"),
        description: text("样例 nums=[3,4,-1,1]。值 3 应该去下标 2，值 1 应该去下标 0。", "For nums=[3,4,-1,1], value 3 belongs at index 2 and value 1 belongs at index 0."),
        operation: text("target = nums[i] - 1", "target = nums[i] - 1"),
        decision: text("只移动范围 1..n 且没有已经归位的值。", "Move only values in 1..n whose target slot does not already hold them."),
        delta: text("开始从左到右整理。", "Start rearranging left to right."),
        array: cells([3, 4, -1, 1], [0]),
        pointers: [{ index: 0, label: "i" }, { index: 2, label: "target" }],
      },
      {
        title: text("交换 3 到下标 2", "Swap 3 into index 2"),
        description: text("nums[0]=3，目标位置是 2，那里不是 3，所以交换。", "nums[0]=3 targets index 2, which does not hold 3, so swap."),
        operation: text("swap nums[0], nums[2]", "swap nums[0], nums[2]"),
        decision: text("交换后下标 2 已经正确。", "After the swap, index 2 is correct."),
        delta: text("[3,4,-1,1] -> [-1,4,3,1]。", "[3,4,-1,1] -> [-1,4,3,1]."),
        array: cells([-1, 4, 3, 1], [0], [2]),
        pointers: [{ index: 0, label: "i" }],
      },
      {
        title: text("继续把 4 和 1 放回去", "Place 4 and 1 as well"),
        description: text("下标 1 的 4 去下标 3，换回来的 1 再去下标 0。", "The 4 at index 1 goes to index 3, and the 1 swapped back then goes to index 0."),
        operation: text("swap 4 -> slot 3; swap 1 -> slot 0", "swap 4 -> slot 3; swap 1 -> slot 0"),
        decision: text("while 循环会一直处理当前位置，直到当前位置不能再归位。", "The while loop keeps handling the current index until it cannot place anything else."),
        delta: text("数组整理成 [1,-1,3,4]。", "The array becomes [1,-1,3,4]."),
        array: cells([1, -1, 3, 4], [1], [0, 2, 3]),
        variables: [{ name: "placed", value: "1,3,4", changed: true }],
      },
      {
        title: text("扫描第一个错位", "Scan for the first mismatch"),
        description: text("下标 1 应该放 2，但实际是 -1，所以缺失的最小正数是 2。", "Index 1 should contain 2, but it contains -1, so the smallest missing positive is 2."),
        operation: text("if nums[i] != i+1 return i+1", "if nums[i] != i+1 return i+1"),
        decision: text("前面的下标都已正确，第一次错位就是最小缺口。", "Earlier slots are correct, so the first mismatch is the smallest gap."),
        delta: text("返回 2。", "Return 2."),
        array: cells([1, -1, 3, 4], [1], [0]),
        result: "answer = 2",
      },
    ],
    "[3,4,-1,1]",
  );
}

function matrixStaircaseSearchCurated(problem: VisualProblem): AlgorithmVisualization {
  const matrix = [
    [1, 4, 7, 11, 15],
    [2, 5, 8, 12, 19],
    [3, 6, 9, 16, 22],
    [10, 13, 14, 17, 24],
    [18, 21, 23, 26, 30],
  ];
  const matrixGrid = (states: Record<string, VisualCell["state"]>): VisualCell[][] => matrix.map((row, rowIndex) => row.map((value, colIndex) => ({
    value: String(value),
    state: states[`${rowIndex},${colIndex}`],
  })));
  const removedColumns234 = {
    "0,2": "done",
    "0,3": "done",
    "0,4": "done",
    "1,2": "muted",
    "1,3": "muted",
    "1,4": "muted",
    "2,2": "muted",
    "2,3": "muted",
    "2,4": "muted",
    "3,2": "muted",
    "3,3": "muted",
    "3,4": "muted",
    "4,2": "muted",
    "4,3": "muted",
    "4,4": "muted",
  } satisfies Record<string, VisualCell["state"]>;
  return makeCurated(
    problem,
    "binary-search",
    "grid",
    text("右上角阶梯搜索", "Top-right Staircase Search"),
    text("这题不是把矩阵摊平成一维二分，而是从右上角每步排除一行或一列。", "This problem does not flatten the matrix into one binary search; it starts top-right and removes a row or column each step."),
    text("右上角同时是当前行最大值、当前列最小值。", "The top-right cell is both the current row's largest and the current column's smallest."),
    "O(rows + cols) time / O(1) space",
    [
      {
        title: text("从右上角开始", "Start from the top-right"),
        description: text("样例 target=5，当前值 15 比目标大。", "For target=5, the current value 15 is larger than the target."),
        operation: text("row=0, col=4", "row=0, col=4"),
        decision: text("15 太大，本列下面只会更大，所以整列可以排除。", "15 is too large; values below it in this column are even larger, so remove the column."),
        delta: text("col: 4 -> 3。", "col: 4 -> 3."),
        grid: matrixGrid({ "0,4": "active", "1,4": "muted", "2,4": "muted", "3,4": "muted", "4,4": "muted" }),
        activeCell: { row: 0, col: 4 },
        variables: [{ name: "target", value: "5" }],
      },
      {
        title: text("继续左移", "Keep moving left"),
        description: text("11 和 7 仍然比 5 大，继续排除所在列。", "11 and 7 are still greater than 5, so remove their columns as well."),
        operation: text("while value > target: col--", "while value > target: col--"),
        decision: text("每次左移都删掉一整列候选。", "Each left move removes a whole candidate column."),
        delta: text("来到值 4。", "Arrive at value 4."),
        grid: matrixGrid({ ...removedColumns234, "0,1": "active" }),
        activeCell: { row: 0, col: 1 },
      },
      {
        title: text("当前值太小就下移", "Move down when too small"),
        description: text("4 比 5 小，当前行左边都更小，所以整行可以排除。", "4 is smaller than 5; everything to its left in this row is smaller, so remove the row."),
        operation: text("row++", "row++"),
        decision: text("下移会保留当前列中更大的候选。", "Moving down keeps larger candidates in the same column."),
        delta: text("来到下一行的 5。", "Move to 5 in the next row."),
        grid: matrixGrid({ ...removedColumns234, "0,0": "muted", "0,1": "done", "1,1": "active" }),
        activeCell: { row: 1, col: 1 },
      },
      {
        title: text("命中目标", "Find the target"),
        description: text("当前值等于 target，返回 true。", "The current value equals target, so return true."),
        operation: text("matrix[row][col] == target", "matrix[row][col] == target"),
        decision: text("每一步排除都不丢失可能答案。", "Every elimination preserves all possible answers."),
        delta: text("搜索结束。", "Search ends."),
        grid: matrixGrid({ ...removedColumns234, "0,0": "muted", "0,1": "done", "1,1": "match" }),
        result: "true",
      },
    ],
    "[[1,4,7,11,15],[2,5,8,12,19],[3,6,9,16,22],[10,13,14,17,24],[18,21,23,26,30]]\n5",
  );
}

function medianSortedArraysCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "sorting",
    "scan",
    text("合并后取中位数", "Merge Then Read Median"),
    text("当前官方题解直接合并两个有序数组，再读取中间位置。", "The current official solution merges the two sorted arrays and then reads the middle position."),
    text("合并结果保持全局有序，中位数只取决于总长度的中间一个或两个元素。", "The merged array is globally sorted; the median depends on the middle one or two values."),
    "O((m+n) log(m+n)) in current Python solution",
    [
      {
        title: text("合并两个数组", "Merge both arrays"),
        description: text("样例 nums1=[1,3], nums2=[2]，合并后是 [1,2,3]。", "For nums1=[1,3], nums2=[2], the merged array is [1,2,3]."),
        operation: text("nums = sorted(nums1 + nums2)", "nums = sorted(nums1 + nums2)"),
        decision: text("这里展示的是当前官方实现，不是经典分割二分。", "This visualization follows the current official implementation, not the classic partition binary search."),
        delta: text("总长度为 3。", "Total length is 3."),
        array: cells([1, 2, 3], [1]),
        variables: [{ name: "mid", value: "1" }],
      },
      {
        title: text("奇数长度读取中间值", "Odd length reads the middle"),
        description: text("长度为奇数，nums[mid] 就是中位数。", "With odd length, nums[mid] is the median."),
        operation: text("return float(nums[mid])", "return float(nums[mid])"),
        decision: text("左右两边元素数量相同。", "The same number of elements sits on both sides."),
        delta: text("返回 2.0。", "Return 2.0."),
        array: cells([1, 2, 3], [1], [0, 2]),
        result: "2.0",
      },
      {
        title: text("偶数长度规则作为旁注", "Even-length rule as a side note"),
        description: text("当前样例是奇数长度；如果总长度为偶数，才取两个中间值平均。", "This sample has odd length; only an even total length averages the two middle values."),
        operation: text("(nums[mid-1] + nums[mid]) / 2", "(nums[mid-1] + nums[mid]) / 2"),
        decision: text("这条分支不改变当前样例的合并数组。", "This branch does not change the merged array for the current sample."),
        delta: text("当前样例仍返回 2.0。", "The current sample still returns 2.0."),
        array: cells([1, 2, 3], [1], [0, 2]),
        variables: [{ name: "even branch", value: "average two middles" }],
        result: "2.0",
      },
    ],
    "[1,3]\n[2]",
  );
}

function bestTimeStockCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "greedy",
    "scan",
    text("最低买入价扫描", "Running Minimum Buy Price"),
    text("官方解法维护历史最低买入价，每天尝试今天卖出。", "The official solution tracks the lowest buy price seen so far and tries selling today."),
    text("处理第 i 天时，low 是 i 之前和当天能用的最低买入价，best 是已知最大利润。", "At day i, low is the cheapest buy price seen so far, and best is the best profit known."),
    "O(n) time / O(1) space",
    [
      {
        title: text("初始化最低价", "Initialize the lowest price"),
        description: text("样例 prices=[7,1,5,3,6,4]。先假设第 0 天买入。", "For prices=[7,1,5,3,6,4], initially buy on day 0."),
        operation: text("low=7, best=0", "low=7, best=0"),
        decision: text("没有未来价格前，利润只能是 0。", "Before seeing a future price, profit is 0."),
        delta: text("开始扫描。", "Start scanning."),
        array: cells([7, 1, 5, 3, 6, 4], [0]),
        variables: [{ name: "low", value: "7" }, { name: "best", value: "0" }],
      },
      {
        title: text("发现更低买点", "Find a cheaper buy"),
        description: text("第 1 天价格是 1，比 low=7 更低，更新买入价。", "Day 1 price is 1, lower than low=7, so update the buy price."),
        operation: text("low = min(low, price)", "low = min(low, price)"),
        decision: text("在更低处买，未来所有卖出都不会更差。", "Buying lower cannot hurt any future sale."),
        delta: text("low: 7 -> 1。", "low: 7 -> 1."),
        array: cells([7, 1, 5, 3, 6, 4], [1], [0]),
        variables: [{ name: "low", value: "1", changed: true }, { name: "best", value: "0" }],
      },
      {
        title: text("尝试今天卖出", "Try selling today"),
        description: text("第 2 天价格是 5，如果在 low=1 买入，利润是 4。", "Day 2 price is 5; buying at low=1 gives profit 4."),
        operation: text("best = max(best, price - low)", "best = max(best, price - low)"),
        decision: text("每一天都只需要问：今天卖出是否更好？", "Each day only asks: is selling today better?"),
        delta: text("best: 0 -> 4。", "best: 0 -> 4."),
        array: cells([7, 1, 5, 3, 6, 4], [2], [0, 1]),
        variables: [{ name: "low", value: "1" }, { name: "best", value: "4", changed: true }],
      },
      {
        title: text("扫描结束", "Finish scanning"),
        description: text("第 4 天价格 6 带来最大利润 5。", "Day 4 price 6 gives the maximum profit 5."),
        operation: text("6 - 1 = 5", "6 - 1 = 5"),
        decision: text("最佳交易是第 1 天买入，第 4 天卖出。", "The best trade is buy on day 1 and sell on day 4."),
        delta: text("返回 5。", "Return 5."),
        array: cells([7, 1, 5, 3, 6, 4], [1, 4], [0, 2, 3, 5]),
        result: "answer = 5",
      },
    ],
    "[7,1,5,3,6,4]",
  );
}

function jumpGameCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "greedy",
    "scan",
    text("最远可达边界", "Farthest Reach Boundary"),
    text("扫描时维护已经能到达的最远下标。", "Scan while maintaining the farthest index currently reachable."),
    text("如果当前位置超过 farthest，说明前面的跳跃都无法抵达这里。", "If the current index passes farthest, no previous jump can reach it."),
    "O(n) time / O(1) space",
    [
      {
        title: text("从下标 0 出发", "Start at index 0"),
        description: text("样例 nums=[2,3,1,1,4]，下标 0 最远能到 2。", "For nums=[2,3,1,1,4], index 0 can reach up to 2."),
        operation: text("farthest=max(0, 0+2)", "farthest=max(0, 0+2)"),
        decision: text("下标 0 可达，所以可以用它扩展边界。", "Index 0 is reachable, so it can extend the boundary."),
        delta: text("farthest=2。", "farthest=2."),
        array: cells([2, 3, 1, 1, 4], [0, 2]),
        pointers: [{ index: 0, label: "i" }, { index: 2, label: "far" }],
      },
      {
        title: text("下标 1 扩展到终点", "Index 1 reaches the end"),
        description: text("下标 1 在当前边界内，nums[1]=3 可以把 farthest 扩展到 4。", "Index 1 is inside the boundary, and nums[1]=3 extends farthest to 4."),
        operation: text("farthest=max(2, 1+3)=4", "farthest=max(2, 1+3)=4"),
        decision: text("farthest 已经覆盖最后一个下标。", "farthest already covers the last index."),
        delta: text("可以到达终点。", "The end is reachable."),
        array: cells([2, 3, 1, 1, 4], [1, 4], [0]),
        pointers: [{ index: 1, label: "i" }, { index: 4, label: "far" }],
        result: "reachable",
      },
      {
        title: text("失败条件是什么", "What failure looks like"),
        description: text("如果扫描到某个 index > farthest，就说明这里无法被任何已见位置跳到。", "If the scan reaches index > farthest, that index cannot be reached from any seen position."),
        operation: text("if index > farthest: return false", "if index > farthest: return false"),
        decision: text("只有这种情况才失败。", "Only this condition fails."),
        delta: text("本例从未失败，返回 true。", "This sample never fails, so return true."),
        array: cells([2, 3, 1, 1, 4], [], [0, 1, 2, 3, 4]),
        result: "true",
      },
    ],
    "[2,3,1,1,4]",
  );
}

function jumpGameIiCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "greedy",
    "scan",
    text("按层扩展跳跃范围", "Layered Jump Range Expansion"),
    text("当前层内的所有下标都能用相同步数到达，扫完层边界后才增加一步。", "All indices in the current layer are reachable with the same number of jumps; increment jumps only after crossing the layer boundary."),
    text("end 是当前步数能覆盖的右边界，farthest 是下一步能覆盖的最远位置。", "end is the boundary reachable with current jumps; farthest is the next boundary."),
    "O(n) time / O(1) space",
    [
      {
        title: text("第 0 层从下标 0 开始", "Layer 0 starts at index 0"),
        description: text("样例 nums=[2,3,1,1,4]，第 0 层边界 end=0。", "For nums=[2,3,1,1,4], layer 0 has boundary end=0."),
        operation: text("farthest=max(0, 0+2)=2", "farthest=max(0, 0+2)=2"),
        decision: text("扫描到 end 时，必须跳一次进入下一层。", "When the scan reaches end, one jump is needed to enter the next layer."),
        delta: text("jumps=1, end=2。", "jumps=1, end=2."),
        array: cells([2, 3, 1, 1, 4], [0, 2]),
        pointers: [{ index: 0, label: "i/end" }, { index: 2, label: "far" }],
        variables: [{ name: "jumps", value: "1", changed: true }],
      },
      {
        title: text("扫描第 1 层候选", "Scan layer 1 candidates"),
        description: text("下标 1 和 2 都是 1 步可达。下标 1 能把下一层扩到 4。", "Indices 1 and 2 are reachable in one jump. Index 1 extends the next layer to 4."),
        operation: text("farthest=max(2, 1+3)=4", "farthest=max(2, 1+3)=4"),
        decision: text("先不立刻加步数，因为还没扫完当前层。", "Do not increment immediately because the current layer has not ended."),
        delta: text("farthest=4。", "farthest=4."),
        array: cells([2, 3, 1, 1, 4], [1, 4], [0]),
        pointers: [{ index: 1, label: "i" }, { index: 2, label: "end" }, { index: 4, label: "far" }],
        variables: [{ name: "jumps", value: "1" }, { name: "farthest", value: "4", changed: true }],
      },
      {
        title: text("到达层边界后提交一次跳跃", "Commit at the layer boundary"),
        description: text("扫描到 i=end=2，当前层结束，进入下一层。", "At i=end=2, the current layer ends and we enter the next layer."),
        operation: text("jumps++; end=farthest", "jumps++; end=farthest"),
        decision: text("新边界 end=4 已覆盖终点。", "The new boundary end=4 covers the target."),
        delta: text("jumps=2。", "jumps=2."),
        array: cells([2, 3, 1, 1, 4], [2, 4], [0, 1]),
        pointers: [{ index: 2, label: "i" }, { index: 4, label: "end/far" }],
        result: "answer = 2",
      },
    ],
    "[2,3,1,1,4]",
  );
}

function houseRobberCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("抢或不抢滚动状态", "Rob or Skip Rolling State"),
    text("每间房只有抢和不抢两种选择，抢当前就必须接在上一个 skip 后面。", "Each house has two choices: rob it or skip it; robbing current must follow the previous skip."),
    text("take 表示抢当前房后的收益，skip 表示不抢当前房后的最好收益。", "take is the profit after robbing current; skip is the best profit after skipping current."),
    "O(n) time / O(1) space",
    [
      {
        title: text("初始没有收益", "Start with no profit"),
        description: text("样例 nums=[1,2,3,1]。处理前 take=0, skip=0。", "For nums=[1,2,3,1], before processing take=0 and skip=0."),
        operation: text("take = skip = 0", "take = skip = 0"),
        decision: text("还没有房屋可选。", "No house has been considered yet."),
        delta: text("准备扫描每间房。", "Prepare to scan houses."),
        array: cells([1, 2, 3, 1]),
        variables: [{ name: "take", value: "0" }, { name: "skip", value: "0" }],
      },
      {
        title: text("处理第一间房", "Process the first house"),
        description: text("抢第 0 间得到 1；不抢仍是 0。", "Robbing house 0 gives 1; skipping remains 0."),
        operation: text("take, skip = skip + value, max(skip, take)", "take, skip = skip + value, max(skip, take)"),
        decision: text("抢当前时不能接旧 take，只能接旧 skip。", "Robbing current cannot follow old take; it must follow old skip."),
        delta: text("take=1, skip=0。", "take=1, skip=0."),
        array: cells([1, 2, 3, 1], [0]),
        variables: [{ name: "take", value: "1", changed: true }, { name: "skip", value: "0" }],
      },
      {
        title: text("在抢与不抢之间切换", "Switch between rob and skip"),
        description: text("处理值 3 时，抢它得到旧 skip+3=4；不抢它保留前一轮最好 2。", "At value 3, robbing it gives old skip+3=4; skipping keeps the previous best 2."),
        operation: text("take=1+3=4; skip=max(1,2)=2", "take=1+3=4; skip=max(1,2)=2"),
        decision: text("两个状态一起滚动，避免建整张 DP 表。", "The two states roll together without a full DP table."),
        delta: text("take=4, skip=2。", "take=4, skip=2."),
        array: cells([1, 2, 3, 1], [2], [0, 1]),
        variables: [{ name: "take", value: "4", changed: true }, { name: "skip", value: "2", changed: true }],
      },
      {
        title: text("取最终较大值", "Take the final maximum"),
        description: text("最后一间处理后，抢或不抢的较大值就是答案。", "After the last house, the larger of rob/skip is the answer."),
        operation: text("return max(take, skip)", "return max(take, skip)"),
        decision: text("不需要知道具体抢了哪些房，只需要最大收益。", "We only need the best profit, not the selected houses."),
        delta: text("答案是 4。", "The answer is 4."),
        array: cells([1, 2, 3, 1], [], [0, 1, 2, 3]),
        result: "answer = 4",
      },
    ],
    "[1,2,3,1]",
  );
}

function perfectSquaresCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("完全平方数 DP", "Perfect Squares DP"),
    text("官方解法令 dp[i] 表示组成 i 的最少平方数个数。", "The official solution lets dp[i] be the fewest square numbers summing to i."),
    text("计算 dp[i] 时，只能从已经更小的 dp[i-square] 转移。", "When computing dp[i], transition only from already smaller dp[i-square]."),
    "O(n sqrt n) time / O(n) space",
    [
      {
        title: text("列出可用平方数", "List usable squares"),
        description: text("样例 n=12，可用平方数是 1、4、9。", "For n=12, usable squares are 1, 4, and 9."),
        operation: text("squares = [1,4,9]", "squares = [1,4,9]"),
        decision: text("只需要不超过 n 的平方数。", "Only squares not greater than n are needed."),
        delta: text("dp[0]=0，其余先视为无穷大。", "dp[0]=0 and the rest start as infinity."),
        dp: [[0, "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
        activeCell: { row: 0, col: 0 },
      },
      {
        title: text("计算 dp[4]", "Compute dp[4]"),
        description: text("可以用 1+1+1+1，也可以直接用 4。取最少得到 1。", "It can be 1+1+1+1, or directly 4. The minimum is 1."),
        operation: text("dp[4] = 1 + min(dp[3], dp[0])", "dp[4] = 1 + min(dp[3], dp[0])"),
        decision: text("dp[0]+1 对应直接拿一个 4。", "dp[0]+1 corresponds to using one 4."),
        delta: text("dp[4]=1。", "dp[4]=1."),
        dp: [[0, 1, 2, 3, 1, "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
        activeCell: { row: 0, col: 4 },
        dependencies: [{ row: 0, col: 0 }, { row: 0, col: 3 }],
      },
      {
        title: text("计算目标 dp[12]", "Compute target dp[12]"),
        description: text("12 可以从 11+1、8+4、3+9 转移，最优是 4+4+4。", "12 can come from 11+1, 8+4, or 3+9; the best is 4+4+4."),
        operation: text("dp[12] = 1 + min(dp[11], dp[8], dp[3])", "dp[12] = 1 + min(dp[11], dp[8], dp[3])"),
        decision: text("选择最小前驱 dp[8]=2，再加一个 4。", "Choose the smallest predecessor dp[8]=2 and add one 4."),
        delta: text("dp[12]=3。", "dp[12]=3."),
        dp: [[0, 1, 2, 3, 1, 2, 3, 4, 2, 1, 2, 3, 3]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
        activeCell: { row: 0, col: 12 },
        dependencies: [{ row: 0, col: 11 }, { row: 0, col: 8 }, { row: 0, col: 3 }],
        result: "answer = 3",
      },
    ],
    "12",
  );
}

function coinChangeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("金额最少硬币 DP", "Minimum Coins by Amount DP"),
    text("官方解法按金额从小到大计算 dp[value]。", "The official solution computes dp[value] from small amounts to large amounts."),
    text("dp[x] 表示凑成金额 x 的最少硬币数；每枚硬币都尝试作为最后一枚。", "dp[x] is the fewest coins for amount x; each coin is tried as the final coin."),
    "O(amount * coins) time / O(amount) space",
    [
      {
        title: text("初始化金额表", "Initialize amount table"),
        description: text("样例 coins=[1,2,5], amount=11。dp[0]=0，其余先设成不可达。", "For coins=[1,2,5], amount=11, dp[0]=0 and all other amounts start unreachable."),
        operation: text("dp=[0,12,12,...]", "dp=[0,12,12,...]"),
        decision: text("amount+1 充当无穷大，因为答案不可能超过 11 枚 1。", "amount+1 acts as infinity because the answer cannot exceed eleven 1-coins."),
        delta: text("开始按金额递增填表。", "Start filling by increasing amount."),
        dp: [[0, "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf", "inf"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
        activeCell: { row: 0, col: 0 },
      },
      {
        title: text("金额 5 可以直接用硬币 5", "Amount 5 can use coin 5"),
        description: text("尝试 coin=5 时看 dp[0]+1，得到 1 枚硬币。", "Trying coin=5 checks dp[0]+1 and gives one coin."),
        operation: text("dp[5]=min(dp[5], dp[0]+1)", "dp[5]=min(dp[5], dp[0]+1)"),
        decision: text("每次转移都表示“最后拿这一枚 coin”。", "Each transition means this coin is the final coin used."),
        delta: text("dp[5]=1。", "dp[5]=1."),
        dp: [[0, 1, 1, 2, 2, 1, "inf", "inf", "inf", "inf", "inf", "inf"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
        activeCell: { row: 0, col: 5 },
        dependencies: [{ row: 0, col: 0 }, { row: 0, col: 3 }, { row: 0, col: 4 }],
      },
      {
        title: text("计算目标金额 11", "Compute target amount 11"),
        description: text("最后一枚可以是 1、2 或 5；最优来自 dp[6]+1，也就是 5+5+1。", "The final coin can be 1, 2, or 5; the best comes from dp[6]+1, giving 5+5+1."),
        operation: text("dp[11] = 1 + min(dp[10], dp[9], dp[6])", "dp[11] = 1 + min(dp[10], dp[9], dp[6])"),
        decision: text("所有可达前驱里取硬币数最少的。", "Choose the reachable predecessor with the fewest coins."),
        delta: text("dp[11]=3。", "dp[11]=3."),
        dp: [[0, 1, 1, 2, 2, 1, 2, 2, 3, 3, 2, 3]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
        activeCell: { row: 0, col: 11 },
        dependencies: [{ row: 0, col: 10 }, { row: 0, col: 9 }, { row: 0, col: 6 }],
        result: "answer = 3",
      },
    ],
    "[1,2,5]\n11",
  );
}

function wordBreakCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("前缀可切分 DP", "Prefix Segmentation DP"),
    text("官方解法用 dp[i] 表示 s 的前 i 个字符是否能被词典切分。", "The official solution uses dp[i] to mean whether the first i characters can be segmented."),
    text("如果存在 j 使 dp[j] 为真且 s[j:i] 是词典单词，则 dp[i] 为真。", "If some dp[j] is true and s[j:i] is a dictionary word, then dp[i] is true."),
    "O(n^2) time / O(n + dictionary) space",
    [
      {
        title: text("空前缀可切分", "The empty prefix is segmentable"),
        description: text('样例 s="leetcode"，词典是 ["leet","code"]。dp[0]=true。', 'For s="leetcode" and dict ["leet","code"], dp[0]=true.'),
        operation: text("dp[0] = true", "dp[0] = true"),
        decision: text("空前缀作为后续单词的起点。", "The empty prefix can start the first word."),
        delta: text("准备枚举结束位置 end。", "Prepare to enumerate end positions."),
        chars: cells(["l", "e", "e", "t", "c", "o", "d", "e"]),
        dp: [["T", "F", "F", "F", "F", "F", "F", "F", "F"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8"],
        activeCell: { row: 0, col: 0 },
      },
      {
        title: text("找到单词 leet", "Find word leet"),
        description: text('end=4 时，dp[0] 为真，且 s[0:4]="leet" 在词典中。', 'At end=4, dp[0] is true and s[0:4]="leet" is in the dictionary.'),
        operation: text("dp[4] = dp[0] && wordSet.has('leet')", "dp[4] = dp[0] && wordSet.has('leet')"),
        decision: text("前 4 个字符可以被切成一个合法单词。", "The first four characters can form one valid word."),
        delta: text("dp[4] 变成 true。", "dp[4] becomes true."),
        chars: cells(["l", "e", "e", "t", "c", "o", "d", "e"], [0, 1, 2, 3]),
        dp: [["T", "F", "F", "F", "T", "F", "F", "F", "F"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8"],
        activeCell: { row: 0, col: 4 },
        dependencies: [{ row: 0, col: 0 }],
      },
      {
        title: text("从可切分前缀继续接 code", "Append code after a valid prefix"),
        description: text('end=8 时，dp[4] 为真，且 s[4:8]="code" 在词典中。', 'At end=8, dp[4] is true and s[4:8]="code" is in the dictionary.'),
        operation: text("dp[8] = dp[4] && wordSet.has('code')", "dp[8] = dp[4] && wordSet.has('code')"),
        decision: text("只有起点 j 之前已经能切分，当前单词才有意义。", "The current word matters only if the prefix before j is already segmentable."),
        delta: text("dp[8]=true，整串可切分。", "dp[8]=true, so the whole string is segmentable."),
        chars: cells(["l", "e", "e", "t", "c", "o", "d", "e"], [4, 5, 6, 7], [0, 1, 2, 3]),
        dp: [["T", "F", "F", "F", "T", "F", "F", "F", "T"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8"],
        activeCell: { row: 0, col: 8 },
        dependencies: [{ row: 0, col: 4 }],
        result: "true",
      },
    ],
    "leetcode\n[\"leet\",\"code\"]",
  );
}

function longestPalindromeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "two-pointers",
    "pointers",
    text("中心扩展", "Expand Around Centers"),
    text("官方解法枚举每个字符和字符间隙作为中心，向两侧扩展。", "The official solution enumerates each character and gap as a center and expands outward."),
    text("只要左右字符相等，当前中心就能继续扩成更长回文。", "As long as both sides match, the current center can expand into a longer palindrome."),
    "O(n^2) time / O(1) space",
    [
      {
        title: text("枚举中心", "Enumerate centers"),
        description: text('样例 s="babad"。既要试奇数中心，也要试偶数间隙。', 'For s="babad", try both odd centers and even gaps.'),
        operation: text("expand(i, i) and expand(i, i+1)", "expand(i, i) and expand(i, i+1)"),
        decision: text("奇数回文如 aba，偶数回文如 bb。", "Odd palindromes look like aba; even palindromes look like bb."),
        delta: text("从每个中心向两边看。", "Look outward from each center."),
        chars: cells(["b", "a", "b", "a", "d"], [0]),
        pointers: [{ index: 0, label: "center" }],
      },
      {
        title: text("以 a 为中心扩展", "Expand around a"),
        description: text("中心在下标 1，左右都是 b，所以 b-a-b 是回文。", "With center at index 1, both sides are b, so b-a-b is a palindrome."),
        operation: text("left--, right++ while s[left] == s[right]", "left--, right++ while s[left] == s[right]"),
        decision: text("相等就继续扩，不相等就停止。", "Keep expanding on equality; stop on mismatch."),
        delta: text('best 更新为 "bab"。', 'best becomes "bab".'),
        chars: cells(["b", "a", "b", "a", "d"], [0, 1, 2]),
        pointers: [{ index: 0, label: "L" }, { index: 1, label: "C" }, { index: 2, label: "R" }],
        result: "best = bab",
      },
      {
        title: text("另一个中心得到 aba", "Another center finds aba"),
        description: text("中心在下标 2，也能扩出 a-b-a，长度同样是 3。", "Center at index 2 expands to a-b-a, also length 3."),
        operation: text("expand(2, 2)", "expand(2, 2)"),
        decision: text("如果长度没有超过当前 best，可以保持原答案。", "If the length does not exceed the current best, keep the existing answer."),
        delta: text("best 仍然是 bab。", "best remains bab."),
        chars: cells(["b", "a", "b", "a", "d"], [1, 2, 3]),
        pointers: [{ index: 1, label: "L" }, { index: 2, label: "C" }, { index: 3, label: "R" }],
      },
      {
        title: text("全部中心试完", "All centers are checked"),
        description: text("最长回文区间已经记录在 best 中。", "The longest palindrome interval is stored in best."),
        operation: text("return s[bestStart:bestEnd]", "return s[bestStart:bestEnd]"),
        decision: text("每个可能回文都有某个中心，因此不会漏解。", "Every palindrome has a center, so none are missed."),
        delta: text("返回 bab。", "Return bab."),
        chars: cells(["b", "a", "b", "a", "d"], [0, 1, 2], [3, 4]),
        result: "bab",
      },
    ],
    "babad",
  );
}

function longestIncreasingSubsequenceCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "binary-search",
    "binary",
    text("tails 二分维护最小结尾", "Binary Search on Tails"),
    text("维护 tails：长度为 len+1 的递增子序列的最小可能结尾。", "Maintain tails: the smallest possible tail of an increasing subsequence of length len+1."),
    text("tails 越小，后续越容易接上更大的数；每个新数用二分找到替换位置。", "Smaller tails are easier to extend later; each new number binary-searches its replacement position."),
    "O(n log n) time / O(n) space",
    [
      {
        title: text("开始为空 tails", "Start with empty tails"),
        description: text("样例 nums=[10,9,2,5,3,7,101,18]。tails 不是最终子序列，只是最优结尾表。", "For nums=[10,9,2,5,3,7,101,18], tails is not the final subsequence; it is a table of best tails."),
        operation: text("tails=[]", "tails=[]"),
        decision: text("还没有任何递增子序列。", "There is no increasing subsequence yet."),
        delta: text("准备逐个读入数字。", "Prepare to read numbers one by one."),
        array: cells([10, 9, 2, 5, 3, 7, 101, 18]),
        variables: [{ name: "tails", value: "[]" }],
      },
      {
        title: text("小值替换结尾", "Smaller values replace tails"),
        description: text("读到 2 后，tails 从 [9] 变成 [2]，长度没变，但结尾更小。", "After reading 2, tails changes from [9] to [2]; the length is unchanged but the tail is smaller."),
        operation: text("lower_bound(tails, 2) = 0", "lower_bound(tails, 2) = 0"),
        decision: text("更小结尾给未来留下更多空间。", "A smaller tail leaves more room for future values."),
        delta: text("tails=[2]。", "tails=[2]."),
        array: cells([10, 9, 2, 5, 3, 7, 101, 18], [2], [0, 1]),
        variables: [{ name: "tails", value: "[2]", changed: true }],
      },
      {
        title: text("能接上就扩展长度", "Extend when possible"),
        description: text("读到 5 时，它大于 tails 最后一个 2，所以追加。", "When reading 5, it is greater than the last tail 2, so append it."),
        operation: text("tails.append(5)", "tails.append(5)"),
        decision: text("出现了长度为 2 的递增子序列。", "An increasing subsequence of length 2 now exists."),
        delta: text("tails=[2,5]。", "tails=[2,5]."),
        array: cells([10, 9, 2, 5, 3, 7, 101, 18], [3], [0, 1, 2]),
        variables: [{ name: "tails", value: "[2,5]", changed: true }],
      },
      {
        title: text("最终长度就是答案", "The final length is the answer"),
        description: text("后续 3 替换 5，7 和 101 扩展，18 替换 101，最终 tails=[2,3,7,18]。", "Later 3 replaces 5, 7 and 101 extend, and 18 replaces 101, ending with tails=[2,3,7,18]."),
        operation: text("return len(tails)", "return len(tails)"),
        decision: text("tails 长度表示能构造出的最长递增长度。", "The length of tails is the longest increasing length."),
        delta: text("答案是 4。", "The answer is 4."),
        array: cells([10, 9, 2, 5, 3, 7, 101, 18], [], [0, 1, 2, 3, 4, 5, 6, 7]),
        variables: [{ name: "tails", value: "[2,3,7,18]" }],
        result: "answer = 4",
      },
    ],
    "[10,9,2,5,3,7,101,18]",
  );
}

function maximumProductSubarrayCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "scan",
    text("最大最小乘积同走", "Track Max and Min Products"),
    text("负数会把最小乘积翻成最大乘积，所以必须同时维护 high 和 low。", "A negative number can turn the smallest product into the largest, so track high and low together."),
    text("high/low 表示以当前位置结尾的最大/最小乘积，best 是全局最大。", "high/low are the max/min products ending at the current index; best is the global maximum."),
    "O(n) time / O(1) space",
    [
      {
        title: text("用第一个数初始化", "Initialize with the first value"),
        description: text("样例 nums=[2,3,-2,4]。以 2 结尾的最大和最小乘积都是 2。", "For nums=[2,3,-2,4], the max and min product ending at 2 are both 2."),
        operation: text("best = high = low = 2", "best = high = low = 2"),
        decision: text("子数组必须非空。", "The subarray must be non-empty."),
        delta: text("开始向右扫描。", "Start scanning rightward."),
        array: cells([2, 3, -2, 4], [0]),
        variables: [{ name: "high", value: "2" }, { name: "low", value: "2" }, { name: "best", value: "2" }],
      },
      {
        title: text("正数扩大最大乘积", "Positive value extends the max product"),
        description: text("读到 3，high=max(3,2*3)=6。", "Reading 3 gives high=max(3,2*3)=6."),
        operation: text("high=max(value, high*value)", "high=max(value, high*value)"),
        decision: text("正数保持大小关系。", "A positive value preserves ordering."),
        delta: text("best 更新到 6。", "best becomes 6."),
        array: cells([2, 3, -2, 4], [1], [0]),
        variables: [{ name: "high", value: "6", changed: true }, { name: "low", value: "3", changed: true }, { name: "best", value: "6", changed: true }],
      },
      {
        title: text("负数先交换 high 和 low", "Swap high and low before a negative"),
        description: text("读到 -2，原来的最小乘积乘负数可能变成最大，所以先交换。", "When reading -2, the old minimum times a negative may become maximum, so swap first."),
        operation: text("if value < 0: high, low = low, high", "if value < 0: high, low = low, high"),
        decision: text("这是这题最容易漏掉的关键。", "This is the key detail most often missed."),
        delta: text("high 变成 -2，low 变成 -12，best 仍是 6。", "high becomes -2, low becomes -12, best stays 6."),
        array: cells([2, 3, -2, 4], [2], [0, 1]),
        variables: [{ name: "high", value: "-2", changed: true }, { name: "low", value: "-12", changed: true }, { name: "best", value: "6" }],
      },
      {
        title: text("结束后读取 best", "Read best at the end"),
        description: text("读到 4 后，以当前结尾最大是 4，但全局最大仍是前面的 6。", "After reading 4, the max ending here is 4, but the global best remains 6."),
        operation: text("best=max(best, high)", "best=max(best, high)"),
        decision: text("答案可以出现在任何结尾，不一定是最后一位。", "The answer may end anywhere, not necessarily at the last index."),
        delta: text("返回 6。", "Return 6."),
        array: cells([2, 3, -2, 4], [], [0, 1, 2, 3]),
        result: "answer = 6",
      },
    ],
    "[2,3,-2,4]",
  );
}

function majorityElementCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "arrays",
    "scan",
    text("Boyer-Moore 抵消计数", "Boyer-Moore Vote Cancellation"),
    text("候选值和不同值两两抵消，剩下的候选就是多数元素。", "The candidate and different values cancel in pairs; the survivor is the majority element."),
    text("count 表示当前候选在未抵消前缀里的净票数。", "count is the candidate's net votes in the uncancelled prefix."),
    "O(n) time / O(1) space",
    [
      {
        title: text("没有候选时重选", "Choose a candidate when count is zero"),
        description: text("样例 nums=[2,2,1,1,1,2,2]。count=0 时，当前值成为新候选。", "For nums=[2,2,1,1,1,2,2], when count=0 the current value becomes the new candidate."),
        operation: text("candidate = 2; count = 1", "candidate = 2; count = 1"),
        decision: text("还没有未抵消的票。", "There are no uncancelled votes yet."),
        delta: text("候选是 2。", "Candidate is 2."),
        array: cells([2, 2, 1, 1, 1, 2, 2], [0]),
        variables: [{ name: "candidate", value: "2", changed: true }, { name: "count", value: "1", changed: true }],
      },
      {
        title: text("相同值加票，不同值抵消", "Same value adds, different value cancels"),
        description: text("第二个 2 让 count 增加；后面的 1 会和候选票抵消。", "The second 2 increases count; later 1s cancel candidate votes."),
        operation: text("count += value == candidate ? 1 : -1", "count += value == candidate ? 1 : -1"),
        decision: text("一张 2 票和一张非 2 票配对删除，不影响多数元素存在性。", "Pairing one 2 vote with one non-2 vote does not change which value can be the majority."),
        delta: text("count 先到 2，再被两个 1 抵消到 0。", "count first reaches 2, then two 1s reduce it to 0."),
        array: cells([2, 2, 1, 1, 1, 2, 2], [3], [0, 1, 2]),
        variables: [{ name: "candidate", value: "2" }, { name: "count", value: "0", changed: true }],
      },
      {
        title: text("重新选择后继续抵消", "Choose again and continue"),
        description: text("count=0 后遇到 1，候选暂时变成 1；最后两个 2 又把候选换回 2。", "After count=0, seeing 1 makes it the temporary candidate; the final two 2s restore candidate 2."),
        operation: text("if count == 0: candidate = value", "if count == 0: candidate = value"),
        decision: text("题目保证多数元素存在，所以最后候选就是答案。", "The problem guarantees a majority element, so the final candidate is the answer."),
        delta: text("最终 candidate=2。", "Final candidate=2."),
        array: cells([2, 2, 1, 1, 1, 2, 2], [], [0, 1, 2, 3, 4, 5, 6]),
        variables: [{ name: "candidate", value: "2", changed: true }, { name: "count", value: "1" }],
        result: "answer = 2",
      },
    ],
    "[2,2,1,1,1,2,2]",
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
        description: text("每个哈希桶就是一个异位词分组；seed 题解会把组内和组间都排序，保证输出稳定。", "Each hash bucket is one anagram group; the seeded solution sorts inside and across groups for deterministic output."),
        operation: text("sort each group, then sort groups", "sort each group, then sort groups"),
        decision: text("桶之间签名不同，不能合并；排序只负责稳定展示。", "Buckets with different signatures cannot merge; sorting only stabilizes presentation."),
        delta: text("得到确定顺序的 3 个分组。", "Produce three groups in deterministic order."),
        hashRows: [
          { key: "aet", value: "[ate, eat, tea]", state: "match" },
          { key: "abt", value: "[bat]" },
          { key: "ant", value: "[nat, tan]" },
        ],
        result: "[[ate,eat,tea],[bat],[nat,tan]]",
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
    text("一个 BFS 状态同时包含 A 车和 B 车的位置；每次只移动其中一辆车一步。", "A BFS state contains both car positions; each transition moves exactly one car by one step."),
    text("visited 记录两辆车的位置组合；目标是 A 到 a 且 B 到 b，返回布尔值。", "visited records the pair of car positions; the goal is A at a and B at b, returning a boolean."),
    "O(states * 8 moves)",
    [
      {
        title: text("起点状态入队", "Enqueue the start state"),
        description: text("样例中 A 在左上，B 在左下，目标分别是 a 和 b。组合状态是搜索节点。", "In the sample, A starts top-left and B bottom-left; their targets are a and b. The paired positions form the search node."),
        operation: text("queue.push((A0, B0))", "queue.push((A0, B0))"),
        decision: text("A 单独到过某格不够，必须连同 B 的位置一起判断是否访问过。", "A car visiting a cell alone is not enough; it must be checked together with the other car's position."),
        delta: text("visited 增加 (A(0,0), B(2,0))。", "visited adds (A(0,0), B(2,0))."),
        grid: [
          [{ value: "A", state: "active" }, { value: "." }, { value: "a" }],
          [{ value: "#", state: "blocked" }, { value: "#", state: "blocked" }, { value: "." }],
          [{ value: "B", state: "active" }, { value: "." }, { value: "b" }],
        ],
        queue: ["A(0,0), B(2,0)"],
      },
      {
        title: text("只移动一辆车", "Move one car at a time"),
        description: text("从当前组合出发，可以尝试移动 A，也可以尝试移动 B；另一辆车保持原位。", "From a paired state, try moving A or moving B; the other car stays in place."),
        operation: text("try move A right; B stays", "try move A right; B stays"),
        decision: text("新位置不能越界、不能是墙，也不能和另一辆车重叠。", "The new position must be in bounds, not a wall, and not overlap the other car."),
        delta: text("合法组合 (A(0,1), B(2,0)) 入队。", "Valid pair (A(0,1), B(2,0)) enters the queue."),
        grid: [
          [{ value: "." }, { value: "A", state: "candidate" }, { value: "a" }],
          [{ value: "#", state: "blocked" }, { value: "#", state: "blocked" }, { value: "." }],
          [{ value: "B", state: "active" }, { value: "." }, { value: "b" }],
        ],
        queue: ["A(0,1), B(2,0)"],
      },
      {
        title: text("过滤非法组合", "Filter invalid paired states"),
        description: text("如果 A 或 B 走进墙、越界，或两辆车落到同一格，这个组合直接丢弃。", "If A or B hits a wall, leaves the grid, or both cars occupy the same cell, discard that pair."),
        operation: text("if invalid: continue", "if invalid: continue"),
        decision: text("BFS 队列里只保留真实可达的停车场状态。", "The BFS queue keeps only physically reachable parking-lot states."),
        delta: text("visited 避免组合状态重复。", "visited prevents duplicate paired states."),
        grid: [
          [{ value: "." }, { value: "A", state: "active" }, { value: "a" }],
          [{ value: "#", state: "blocked" }, { value: "#", state: "blocked" }, { value: "." }],
          [{ value: "." }, { value: "B", state: "candidate" }, { value: "b" }],
        ],
        queue: ["A(0,1), B(2,1)"],
      },
      {
        title: text("到达各自车位", "Reach both assigned spots"),
        description: text("只有 A 在 a 且 B 在 b 时才成功；到达后返回 true。", "Success requires A at a and B at b; return true when that paired state is reached."),
        operation: text("if A == spotA && B == spotB return true", "if A == spotA && B == spotB return true"),
        decision: text("这题问能否停车，不需要把最短步数作为答案。", "This problem asks whether parking is possible, not for the shortest distance as the output."),
        delta: text("目标组合可达，返回 true。", "The target pair is reachable, so return true."),
        grid: [
          [{ value: "." }, { value: "." }, { value: "A", state: "match" }],
          [{ value: "#", state: "blocked" }, { value: "#", state: "blocked" }, { value: "." }],
          [{ value: "." }, { value: "." }, { value: "B", state: "match" }],
        ],
        result: "true",
      },
    ],
    '[["A",".","a"],["#","#","."],["B",".","b"]]',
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

function topKFrequentCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "heap",
    "hash",
    text("计频后稳定取前 K", "Count Frequencies then Take Top K"),
    text("当前官方解法先用 Counter 统计频率，再按频率降序和值升序排序。", "The current official solution counts frequencies, then sorts by descending frequency and ascending value."),
    text("排序键是 (-frequency, value)，不是第 k 大数的小根堆。", "The sorting key is (-frequency, value), not a kth-largest min-heap."),
    "O(n log n) time / O(n) space",
    [
      {
        title: text("统计每个值出现次数", "Count each value"),
        description: text("样例 nums=[1,1,1,2,2,3], k=2。", "For nums=[1,1,1,2,2,3], k=2."),
        operation: text("counts = Counter(nums)", "counts = Counter(nums)"),
        decision: text("Top K Frequent 的候选是“值 + 频率”二元信息。", "Top K Frequent candidates are value-frequency pairs."),
        delta: text("1 出现 3 次，2 出现 2 次，3 出现 1 次。", "1 appears 3 times, 2 appears 2 times, and 3 appears once."),
        array: cells([1, 1, 1, 2, 2, 3], [0, 1, 2]),
        hashRows: [{ key: "1", value: "3", state: "match" }, { key: "2", value: "2" }, { key: "3", value: "1" }],
      },
      {
        title: text("按频率排序", "Sort by frequency"),
        description: text("频率高的在前；频率相同则值小的在前，保证输出稳定。", "Higher frequency comes first; ties use smaller value first for deterministic output."),
        operation: text("sorted(counts.items(), key=(-freq, value))", "sorted(counts.items(), key=(-freq, value))"),
        decision: text("这一步和第 k 大元素的数值堆不是同一个问题。", "This is different from a value heap for kth largest."),
        delta: text("排序后是 [(1,3),(2,2),(3,1)]。", "Sorted pairs are [(1,3),(2,2),(3,1)]."),
        hashRows: [{ key: "1", value: "freq=3", state: "match" }, { key: "2", value: "freq=2", state: "match" }, { key: "3", value: "freq=1" }],
        queue: ["1:3", "2:2", "3:1"],
      },
      {
        title: text("取前 k 个值", "Take the first k values"),
        description: text("只返回值，不返回频率。", "Return values only, not frequencies."),
        operation: text("return first k values", "return first k values"),
        decision: text("前两个频率最高的是 1 和 2。", "The two highest-frequency values are 1 and 2."),
        delta: text("返回 [1,2]。", "Return [1,2]."),
        array: cells([1, 2], [], [0, 1]),
        result: "[1,2]",
      },
    ],
    "[1,1,1,2,2,3]\n2",
  );
}

function slidingWindowMaximumCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "sliding-window",
    "window",
    text("单调队列维护窗口最大值", "Monotonic Queue for Window Maximum"),
    text("队列里保存窗口内可能成为最大值的下标，且对应值递减。", "The deque stores indices inside the window whose values decrease from front to back."),
    text("队首永远是当前窗口最大值；过期下标必须先出队。", "The deque front is the current window maximum; expired indices must be removed first."),
    "O(n) time / O(k) space",
    [
      {
        title: text("建立第一个窗口", "Build the first window"),
        description: text("样例 nums=[1,3,-1,-3,5,3,6,7], k=3。读到 3 时弹掉更小的 1。", "For nums=[1,3,-1,-3,5,3,6,7], k=3. Reading 3 pops the smaller 1."),
        operation: text("while nums[deque[-1]] <= value: pop back", "while nums[deque[-1]] <= value: pop back"),
        decision: text("更小且更靠左的值不可能再成为未来窗口最大值。", "A smaller older value cannot become a future window maximum."),
        delta: text("deque=[1,2]，队首值 3。", "deque=[1,2], front value is 3."),
        array: cells([1, 3, -1, -3, 5, 3, 6, 7], [0, 1, 2]),
        window: { start: 0, end: 2 },
        queue: ["1:3", "2:-1"],
        result: "max=3",
      },
      {
        title: text("窗口右移并清理过期下标", "Slide and remove expired indices"),
        description: text("当 right=3 时，窗口是 [1,3]，下标 0 已经过期；队首下标 1 仍有效。", "When right=3, the window is [1,3]; index 0 is expired, while front index 1 remains valid."),
        operation: text("if deque[0] <= right-k: popleft()", "if deque[0] <= right-k: popleft()"),
        decision: text("队列里只能保留当前窗口内的下标。", "The deque may contain only indices inside the current window."),
        delta: text("当前窗口最大值仍是 nums[1]=3。", "The current maximum is still nums[1]=3."),
        array: cells([1, 3, -1, -3, 5, 3, 6, 7], [1, 2, 3], [0]),
        window: { start: 1, end: 3 },
        queue: ["1:3", "2:-1", "3:-3"],
        result: "max=3",
      },
      {
        title: text("新大值清空较弱候选", "A larger value removes weaker candidates"),
        description: text("读到 5 时，3、-1、-3 都比 5 小，全部从队尾弹出。", "Reading 5 pops 3, -1, and -3 from the back because all are smaller."),
        operation: text("push index 4", "push index 4"),
        decision: text("5 在更右边且更大，会支配这些旧候选。", "5 is newer and larger, so it dominates those old candidates."),
        delta: text("deque=[4]，输出 5。", "deque=[4], output 5."),
        array: cells([1, 3, -1, -3, 5, 3, 6, 7], [2, 3, 4], [0, 1]),
        window: { start: 2, end: 4 },
        queue: ["4:5"],
        result: "max=5",
      },
      {
        title: text("得到所有窗口最大值", "Produce all window maxima"),
        description: text("后续同理，队首依次给出每个窗口最大值。", "The same rule gives every later window maximum from the deque front."),
        operation: text("answer.push(nums[deque[0]])", "answer.push(nums[deque[0]])"),
        decision: text("每个下标最多进队出队一次。", "Each index enters and leaves the deque at most once."),
        delta: text("答案是 [3,3,5,5,6,7]。", "The answer is [3,3,5,5,6,7]."),
        array: cells([3, 3, 5, 5, 6, 7], [], [0, 1, 2, 3, 4, 5]),
        result: "[3,3,5,5,6,7]",
      },
    ],
    "[1,3,-1,-3,5,3,6,7]\n3",
  );
}

function mergeKSortedListsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "heap",
    "heap",
    text("最小堆合并 K 路", "Min-heap K-way Merge"),
    text("堆中保存每条链表当前最小的未输出节点。", "The heap stores the current smallest unmerged node from each list."),
    text("每次弹出全局最小值，再把它所在链表的下一个节点入堆。", "Pop the global minimum, then push the next node from the same list."),
    "O(N log k) time / O(k) space",
    [
      {
        title: text("每条链表头节点入堆", "Push every list head"),
        description: text("样例三条链表头分别是 1、1、2。", "The sample list heads are 1, 1, and 2."),
        operation: text("push (value, listId, node)", "push (value, listId, node)"),
        decision: text("堆顶就是所有链表当前头里最小的节点。", "The heap top is the smallest among all current list heads."),
        delta: text("heap=[1:L0, 1:L1, 2:L2]。", "heap=[1:L0, 1:L1, 2:L2]."),
        queue: ["1:L0", "1:L1", "2:L2"],
        array: cells(["L0:1->4->5", "L1:1->3->4", "L2:2->6"], [0, 1, 2]),
      },
      {
        title: text("弹出最小并推进来源链表", "Pop minimum and advance its list"),
        description: text("弹出 L0 的 1 后，把 L0 的下一个节点 4 入堆。", "After popping 1 from L0, push L0's next node 4."),
        operation: text("pop 1:L0; push 4:L0", "pop 1:L0; push 4:L0"),
        decision: text("其他链表头保持在堆里等待比较。", "Other list heads remain in the heap for comparison."),
        delta: text("输出链表追加 1。", "Append 1 to the output list."),
        queue: ["1:L1", "2:L2", "4:L0"],
        result: "merged = 1",
      },
      {
        title: text("持续弹出形成有序结果", "Keep popping to form sorted output"),
        description: text("堆每次只暴露当前最小节点，所以输出天然有序。", "The heap exposes the current minimum each time, so the output stays sorted."),
        operation: text("repeat until heap empty", "repeat until heap empty"),
        decision: text("堆为空表示所有链表都已经耗尽。", "An empty heap means all lists are exhausted."),
        delta: text("最终合并为 [1,1,2,3,4,4,5,6]。", "The final merged list is [1,1,2,3,4,4,5,6]."),
        array: cells([1, 1, 2, 3, 4, 4, 5, 6], [], [0, 1, 2, 3, 4, 5, 6, 7]),
        result: "[1,1,2,3,4,4,5,6]",
      },
    ],
    "[[1,4,5],[1,3,4],[2,6]]",
  );
}

function minStackCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "stack",
    "design",
    text("主栈 + 最小值栈", "Value Stack + Minimum Stack"),
    text("每次 push 时，辅助栈同步记录当前位置的最小值。", "On every push, the helper stack records the running minimum at that depth."),
    text("两个栈同进同出，所以 getMin 只需要读 mins 栈顶。", "Both stacks push and pop together, so getMin reads the top of mins."),
    "O(1) per operation / O(n) space",
    [
      {
        title: text("push(-2)", "push(-2)"),
        description: text("主栈压入 -2，最小值栈也压入当前最小值 -2。", "Push -2 to values and push running minimum -2 to mins."),
        operation: text("stack.push(-2); mins.push(-2)", "stack.push(-2); mins.push(-2)"),
        decision: text("第一个元素就是当前最小值。", "The first value is the current minimum."),
        delta: text("mins 顶部为 -2。", "The top of mins is -2."),
        stack: [{ index: 0, value: "-2", state: "active" }],
        queue: ["mins: -2"],
      },
      {
        title: text("push(0), push(-3)", "push(0), push(-3)"),
        description: text("push(0) 时最小值仍是 -2；push(-3) 后最小值变成 -3。", "push(0) keeps min -2; push(-3) changes min to -3."),
        operation: text("mins.push(min(value, mins[-1]))", "mins.push(min(value, mins[-1]))"),
        decision: text("mins 的每一层都对齐 stack 的同一层。", "Each mins entry aligns with the same depth in stack."),
        delta: text("stack=[-2,0,-3], mins=[-2,-2,-3]。", "stack=[-2,0,-3], mins=[-2,-2,-3]."),
        stack: [{ index: 0, value: "-2" }, { index: 1, value: "0" }, { index: 2, value: "-3", state: "active" }],
        queue: ["mins: -2", "-2", "-3"],
      },
      {
        title: text("getMin 后 pop", "getMin then pop"),
        description: text("getMin 直接返回 mins 顶部 -3；pop 时两个栈都弹出。", "getMin returns top of mins, -3; pop removes from both stacks."),
        operation: text("return mins[-1]; stack.pop(); mins.pop()", "return mins[-1]; stack.pop(); mins.pop()"),
        decision: text("同步弹出后，旧的最小值 -2 自动恢复。", "After synchronized pop, the previous minimum -2 is restored."),
        delta: text("getMin=-3，pop 后 getMin=-2。", "getMin=-3; after pop, getMin=-2."),
        stack: [{ index: 0, value: "-2" }, { index: 1, value: "0", state: "active" }],
        queue: ["mins: -2", "-2"],
        result: "[-3, -2]",
      },
    ],
    '["MinStack","push","push","push","getMin","pop","top","getMin"]',
  );
}

function largestRectangleCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "monotonic-stack",
    "stack",
    text("递增栈结算矩形", "Increasing Stack Settles Rectangles"),
    text("栈里保存高度递增的柱子下标；遇到更矮柱子时弹出并结算面积。", "The stack stores indices with increasing heights; a shorter bar pops and settles areas."),
    text("被弹出的柱子高度是矩形高，左右边界由当前下标和新栈顶决定。", "The popped bar is the rectangle height; current index and new stack top determine width."),
    "O(n) time / O(n) space",
    [
      {
        title: text("递增高度入栈", "Push increasing heights"),
        description: text("样例 heights=[2,1,5,6,2,3]。读到 5、6 时保持递增，直接入栈。", "For heights=[2,1,5,6,2,3], reading 5 and 6 keeps the stack increasing."),
        operation: text("stack.push(index)", "stack.push(index)"),
        decision: text("还没遇到右侧更矮边界，面积暂时不能确定。", "No shorter right boundary has appeared, so areas are unresolved."),
        delta: text("stack=[1:1,2:5,3:6]。", "stack=[1:1,2:5,3:6]."),
        array: cells([2, 1, 5, 6, 2, 3], [3]),
        stack: [{ index: 1, value: "1" }, { index: 2, value: "5" }, { index: 3, value: "6", state: "active" }],
      },
      {
        title: text("遇到更矮的 2，弹出 6", "A shorter 2 pops height 6"),
        description: text("当前高度 2 小于栈顶 6，说明 6 的右边界确定在当前下标前一位。", "Current height 2 is less than stack top 6, so 6's right boundary is before the current index."),
        operation: text("area = 6 * (4 - 2 - 1)", "area = 6 * (4 - 2 - 1)"),
        decision: text("弹出后栈顶 5 的下标 2 是左边界。", "After popping, index 2 with height 5 is the left boundary."),
        delta: text("面积候选为 6。", "Area candidate is 6."),
        array: cells([2, 1, 5, 6, 2, 3], [4], [3]),
        stack: [{ index: 1, value: "1" }, { index: 2, value: "5", state: "active" }],
        variables: [{ name: "best", value: "6", changed: true }],
      },
      {
        title: text("继续弹出 5，得到最大面积", "Pop 5 and get the best area"),
        description: text("5 的右边界同样是下标 3，左边界是高度 1 的下标 1。宽度为 2。", "Height 5 also has right boundary 3 and left boundary index 1 with height 1. Width is 2."),
        operation: text("area = 5 * (4 - 1 - 1) = 10", "area = 5 * (4 - 1 - 1) = 10"),
        decision: text("更矮的 2 迫使所有高于 2 的柱子结算。", "The shorter 2 forces all taller bars to settle."),
        delta: text("best 更新为 10。", "best becomes 10."),
        array: cells([2, 1, 5, 6, 2, 3], [2, 3, 4], [0, 1]),
        stack: [{ index: 1, value: "1" }, { index: 4, value: "2", state: "active" }],
        variables: [{ name: "best", value: "10", changed: true }],
        result: "answer = 10",
      },
    ],
    "[2,1,5,6,2,3]",
  );
}

function medianFinderCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "heap",
    "heap",
    text("双堆平衡中位数", "Two Heaps Balance the Median"),
    text("低半区用最大堆，高半区用最小堆，插入后保持两边大小平衡。", "Use a max-heap for the lower half and a min-heap for the upper half, rebalancing after insertion."),
    text("low 可以比 high 多一个元素；奇数读 low 顶，偶数读两个堆顶平均。", "low may have one extra item; odd counts read low top, even counts average both tops."),
    "O(log n) add / O(1) findMedian",
    [
      {
        title: text("addNum(1)", "addNum(1)"),
        description: text("先压入 low，再把 low 的最大值移到 high，最后必要时平衡回来。", "Push into low first, move low's max to high, then rebalance if needed."),
        operation: text("push low; move top to high; rebalance", "push low; move top to high; rebalance"),
        decision: text("保持 low 存较小一半，high 存较大一半。", "Keep the smaller half in low and the larger half in high."),
        delta: text("low=[1], high=[]。", "low=[1], high=[]."),
        queue: ["low(max): 1", "high(min):"],
      },
      {
        title: text("addNum(2) 后读中位数", "addNum(2), then find median"),
        description: text("两个堆大小相同，中位数是两个堆顶平均。", "The heaps have equal size, so the median is the average of both tops."),
        operation: text("median = (lowTop + highTop) / 2", "median = (lowTop + highTop) / 2"),
        decision: text("lowTop=1，highTop=2。", "lowTop=1 and highTop=2."),
        delta: text("中位数是 1.5。", "Median is 1.5."),
        queue: ["low(max): 1", "high(min): 2"],
        result: "1.5",
      },
      {
        title: text("addNum(3) 后 low 多一个", "After addNum(3), low has one extra"),
        description: text("重平衡后 low=[2,1]，high=[3]，总数为奇数。", "After rebalancing, low=[2,1] and high=[3], with odd total count."),
        operation: text("return -low[0]", "return -low[0]"),
        decision: text("low 顶就是中间值。", "The top of low is the middle value."),
        delta: text("中位数是 2。", "Median is 2."),
        queue: ["low(max): 2,1", "high(min): 3"],
        result: "2.0",
      },
    ],
    '["MedianFinder","addNum","addNum","findMedian","addNum","findMedian"]',
  );
}

function scaledAttentionCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "ai-basics",
    "numeric",
    text("缩放点积注意力数值链路", "Scaled Dot-product Attention Numeric Flow"),
    text("先算 query 和每个 key 的缩放点积分数，再 softmax，最后加权 value。", "Compute scaled dot-product scores between the query and keys, softmax them, then weight the values."),
    text("softmax 概率用于 value 加权；缩放因子是 sqrt(d)。", "Softmax probabilities weight the values; the scale factor is sqrt(d)."),
    "O(tokens * dim)",
    [
      {
        title: text("计算缩放分数", "Compute scaled scores"),
        description: text("样例 q=[1,0]，d=2，所以第一个分数是 1/sqrt(2)=0.7071，第二个是 0。", "For q=[1,0] and d=2, the first score is 1/sqrt(2)=0.7071 and the second is 0."),
        operation: text("score_i = dot(q, k_i) / sqrt(d)", "score_i = dot(q, k_i) / sqrt(d)"),
        decision: text("缩放让维度较大时分数不过度放大。", "Scaling avoids overly large scores when dimension grows."),
        delta: text("scores=[0.7071,0.0000]。", "scores=[0.7071,0.0000]."),
        array: cells(["score0=0.7071", "score1=0.0000"], [0, 1]),
      },
      {
        title: text("稳定 softmax", "Stable softmax"),
        description: text("减去最大分数 0.7071 后再取指数。", "Subtract max score 0.7071 before exponentiating."),
        operation: text("weights = softmax(scores)", "weights = softmax(scores)"),
        decision: text("两个权重相加为 1。", "The two weights sum to 1."),
        delta: text("weights=[0.6698,0.3302]。", "weights=[0.6698,0.3302]."),
        array: cells(["0.6698", "0.3302"], [0, 1]),
      },
      {
        title: text("加权 value 向量", "Weight value vectors"),
        description: text("输出向量是 0.6698*[10,0] + 0.3302*[0,10]。", "The output is 0.6698*[10,0] + 0.3302*[0,10]."),
        operation: text("sum(weight_i * value_i)", "sum(weight_i * value_i)"),
        decision: text("概率越高的 value 贡献越大。", "The value with higher probability contributes more."),
        delta: text("结果四舍五入为 [6.6976,3.3024]。", "Rounded result is [6.6976,3.3024]."),
        result: "[6.6976,3.3024]",
      },
    ],
    "[1,0]\n[[1,0],[0,1]]\n[[10,0],[0,10]]",
  );
}

function attentionMaskCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "ai-basics",
    "numeric",
    text("Mask 后稳定 Softmax", "Masked Stable Softmax"),
    text("只在 mask=1 的位置参与 softmax，被屏蔽位置概率固定为 0。", "Only mask=1 positions participate in softmax; masked positions get probability 0."),
    text("最大值、指数和分母都只看可见位置。", "The max, exponentials, and denominator only use visible positions."),
    "O(n) time / O(n) space",
    [
      {
        title: text("标出可见分数", "Mark visible scores"),
        description: text("样例 scores=[1,2,3], mask=[1,1,0]，第三个位置被屏蔽。", "For scores=[1,2,3], mask=[1,1,0], the third position is masked."),
        operation: text("visible = scores where mask == 1", "visible = scores where mask == 1"),
        decision: text("被屏蔽的 3 不参与最大值计算。", "The masked 3 does not participate in max computation."),
        delta: text("visible max = 2。", "visible max = 2."),
        array: cells(["1 visible", "2 visible", "3 masked"], [0, 1], [2]),
      },
      {
        title: text("只对可见位置求指数", "Exponentiate visible positions only"),
        description: text("减去 2 后，可见指数是 exp(-1) 和 exp(0)，屏蔽位为 0。", "After subtracting 2, visible exponentials are exp(-1) and exp(0); the masked position is 0."),
        operation: text("exp = mask ? exp(score-max) : 0", "exp = mask ? exp(score-max) : 0"),
        decision: text("分母只累加 0.3679 + 1。", "The denominator is only 0.3679 + 1."),
        delta: text("denom=1.3679。", "denom=1.3679."),
        array: cells(["0.3679", "1.0000", "0.0000"], [0, 1], [2]),
      },
      {
        title: text("归一化并保留屏蔽位为 0", "Normalize and keep masked probability at zero"),
        description: text("可见位置除以分母，屏蔽位置直接输出 0。", "Visible positions divide by the denominator; masked positions output 0."),
        operation: text("prob_i = exp_i / denom", "prob_i = exp_i / denom"),
        decision: text("输出概率仍然只在可见位置上和为 1。", "Probabilities over visible positions still sum to 1."),
        delta: text("返回 [0.2689,0.7311,0.0000]。", "Return [0.2689,0.7311,0.0000]."),
        array: cells(["0.2689", "0.7311", "0.0000"], [0, 1], [2]),
        result: "[0.2689,0.7311,0.0000]",
      },
    ],
    "[1.0,2.0,3.0]\n[1,1,0]",
  );
}

function logisticSigmoidCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "ai-basics",
    "numeric",
    text("线性打分到稳定 Sigmoid", "Linear Score to Stable Sigmoid"),
    text("先算 z=w·x+b，再按 z 的正负选择数值稳定的 sigmoid 写法。", "Compute z=w dot x + b, then choose a numerically stable sigmoid formula based on z's sign."),
    text("z>=0 用 1/(1+exp(-z))，z<0 用 exp(z)/(1+exp(z))。", "For z>=0 use 1/(1+exp(-z)); for z<0 use exp(z)/(1+exp(z))."),
    "O(dimensions) time / O(1) space",
    [
      {
        title: text("对齐维度并做点积", "Align dimensions and dot"),
        description: text("样例 w=[0.5,-0.25], x=[2,4], b=0.1。", "For w=[0.5,-0.25], x=[2,4], b=0.1."),
        operation: text("z = 0.5*2 + (-0.25)*4 + 0.1", "z = 0.5*2 + (-0.25)*4 + 0.1"),
        decision: text("权重和输入必须一一对应。", "Weights and inputs must align dimension by dimension."),
        delta: text("z=0.1。", "z=0.1."),
        array: cells(["0.5*2=1.0", "-0.25*4=-1.0", "b=0.1"], [0, 1, 2]),
        variables: [{ name: "z", value: "0.1", changed: true }],
      },
      {
        title: text("选择稳定分支", "Choose stable branch"),
        description: text("z 为正，使用 1/(1+exp(-z))，避免 exp(z) 在大正数时溢出。", "z is positive, so use 1/(1+exp(-z)) to avoid exp(z) overflow for large positive z."),
        operation: text("p = 1 / (1 + exp(-0.1))", "p = 1 / (1 + exp(-0.1))"),
        decision: text("正负分支结果数学等价，但数值稳定性不同。", "Both branches are mathematically equivalent but differ in numerical stability."),
        delta: text("p≈0.524979。", "p≈0.524979."),
        variables: [{ name: "p", value: "0.524979", changed: true }],
      },
      {
        title: text("按题目格式输出", "Format the answer"),
        description: text("判题要求保留 4 位小数。", "The judge expects four decimal places."),
        operation: text("format(p, '.4f')", "format(p, '.4f')"),
        decision: text("不要提前四舍五入中间值。", "Do not round intermediate values early."),
        delta: text("输出 0.5250。", "Output 0.5250."),
        result: "0.5250",
      },
    ],
    "[0.5,-0.25]\n0.1\n[2.0,4.0]",
  );
}

function knnVoteCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "ai-basics",
    "numeric",
    text("平方距离排序投票", "Squared-distance Ranking Vote"),
    text("计算 query 到每个训练点的平方距离，排序后取最近 k 个标签投票。", "Compute squared distances from query to each training point, sort, then vote among the nearest k labels."),
    text("平方距离足够比较远近；平票时按标签字典序。", "Squared distance is enough for ranking; label ties use lexicographic order."),
    "O(n log n) time / O(n) space",
    [
      {
        title: text("计算平方距离", "Compute squared distances"),
        description: text("query=[0.2,0.1] 到三个点的平方距离分别是 0.05、1.45、47.05。", "For query=[0.2,0.1], squared distances are 0.05, 1.45, and 47.05."),
        operation: text("dist = sum((point[d]-query[d])^2)", "dist = sum((point[d]-query[d])^2)"),
        decision: text("不用开平方，因为排序顺序不变。", "No square root is needed because order is unchanged."),
        delta: text("最近的是前两个 A 点。", "The two closest are the first two A points."),
        array: cells(["A:0.05", "A:1.45", "B:47.05"], [0, 1]),
      },
      {
        title: text("按距离和原下标排序", "Sort by distance and original index"),
        description: text("距离相同时原下标提供稳定顺序。", "The original index gives deterministic order for equal distances."),
        operation: text("sort by (distance, index)", "sort by (distance, index)"),
        decision: text("取前 k=3 个标签参与投票。", "Take the first k=3 labels for voting."),
        delta: text("labels=[A,A,B]。", "labels=[A,A,B]."),
        array: cells(["A", "A", "B"], [0, 1, 2]),
      },
      {
        title: text("多数投票", "Majority vote"),
        description: text("A 得 2 票，B 得 1 票，所以预测 A。", "A has 2 votes and B has 1, so predict A."),
        operation: text("Counter(labels).most_common", "Counter(labels).most_common"),
        decision: text("若票数相同，标签字典序更小者获胜。", "If votes tie, the lexicographically smaller label wins."),
        delta: text("返回 A。", "Return A."),
        hashRows: [{ key: "A", value: "2", state: "match" }, { key: "B", value: "1" }],
        result: "A",
      },
    ],
    "[[0,0],[1,1],[5,5]]\n[\"A\",\"A\",\"B\"]\n[0.2,0.1]\n3",
  );
}

function rotateArrayCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "arrays",
    "scan",
    text("切片右旋", "Slice-based Right Rotation"),
    text("当前官方解法把后 k 个元素接到前面，再接剩余前缀。", "The current official solution moves the last k elements to the front, followed by the remaining prefix."),
    text("先对 k 取模，避免旋转圈数超过数组长度。", "Reduce k modulo n first so full rotations are ignored."),
    "O(n) time / O(n) space in current solution",
    [
      {
        title: text("先取模", "Normalize k"),
        description: text("样例 nums=[1,2,3,4,5,6,7], k=3。数组长度是 7，所以 k 仍为 3。", "For nums=[1,2,3,4,5,6,7], k=3. The length is 7, so k stays 3."),
        operation: text("k %= len(nums)", "k %= len(nums)"),
        decision: text("旋转 7 次等于没旋转。", "Rotating 7 times is the same as no rotation."),
        delta: text("k=3。", "k=3."),
        array: cells([1, 2, 3, 4, 5, 6, 7], [4, 5, 6]),
      },
      {
        title: text("切出后 k 个元素", "Take the last k elements"),
        description: text("后 3 个元素 [5,6,7] 会移动到最前面。", "The last three elements [5,6,7] move to the front."),
        operation: text("tail = nums[-k:]", "tail = nums[-k:]"),
        decision: text("它们右旋后越过数组末尾回到开头。", "After right rotation, they wrap around to the start."),
        delta: text("tail=[5,6,7]。", "tail=[5,6,7]."),
        array: cells([1, 2, 3, 4, 5, 6, 7], [4, 5, 6], [0, 1, 2, 3]),
      },
      {
        title: text("拼接前缀", "Append the remaining prefix"),
        description: text("前 n-k 个元素 [1,2,3,4] 接到后面。", "The first n-k elements [1,2,3,4] are appended after the tail."),
        operation: text("return nums[-k:] + nums[:-k]", "return nums[-k:] + nums[:-k]"),
        decision: text("这个可视化匹配当前官方代码的切片实现。", "This visualization matches the current seeded slicing implementation."),
        delta: text("结果是 [5,6,7,1,2,3,4]。", "The result is [5,6,7,1,2,3,4]."),
        array: cells([5, 6, 7, 1, 2, 3, 4], [], [0, 1, 2, 3, 4, 5, 6]),
        result: "[5,6,7,1,2,3,4]",
      },
    ],
    "[1,2,3,4,5,6,7]\n3",
  );
}

function nextPermutationCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "arrays",
    "pointers",
    text("字典序下一个排列", "Next Lexicographic Permutation"),
    text("从右找第一个下降点 pivot，交换右侧刚好更大的数，再反转后缀。", "Find the first descending pivot from the right, swap with the next larger suffix value, then reverse the suffix."),
    text("pivot 右侧原本是非递增后缀，反转后变成最小升序后缀。", "The suffix right of pivot is non-increasing; reversing it makes the smallest ascending suffix."),
    "O(n) time / O(1) extra space",
    [
      {
        title: text("从右寻找 pivot", "Find pivot from the right"),
        description: text("样例 nums=[1,2,3]。从右看，2 < 3，所以 pivot 是下标 1。", "For nums=[1,2,3], from the right 2 < 3, so pivot is index 1."),
        operation: text("while nums[pivot] >= nums[pivot+1]: pivot--", "while nums[pivot] >= nums[pivot+1]: pivot--"),
        decision: text("pivot 是还能变大的最右位置。", "pivot is the rightmost position that can be increased."),
        delta: text("pivot=1，值为 2。", "pivot=1, value 2."),
        array: cells([1, 2, 3], [1, 2]),
        pointers: [{ index: 1, label: "pivot" }],
      },
      {
        title: text("找右侧刚好更大的数", "Find the next larger value on the right"),
        description: text("从右往左找第一个大于 2 的数，这里是 3。", "Scan from the right for the first value greater than 2; here it is 3."),
        operation: text("while nums[swap] <= nums[pivot]: swap--", "while nums[swap] <= nums[pivot]: swap--"),
        decision: text("越靠右的可交换值越接近 pivot，能保证增量最小。", "The rightmost valid swap value gives the smallest increase."),
        delta: text("swap=2。", "swap=2."),
        array: cells([1, 2, 3], [1, 2]),
        pointers: [{ index: 1, label: "pivot" }, { index: 2, label: "swap" }],
      },
      {
        title: text("交换并反转后缀", "Swap and reverse suffix"),
        description: text("交换得到 [1,3,2]；pivot 后缀只有一个元素，反转后不变。", "Swap to get [1,3,2]; the suffix after pivot has one element, so reversing changes nothing."),
        operation: text("swap; reverse(nums[pivot+1:])", "swap; reverse(nums[pivot+1:])"),
        decision: text("反转后缀让结果成为刚好大于原排列的最小排列。", "Reversing the suffix makes the result the smallest permutation greater than the original."),
        delta: text("返回 [1,3,2]。", "Return [1,3,2]."),
        array: cells([1, 3, 2], [], [0, 1, 2]),
        result: "[1,3,2]",
      },
    ],
    "[1,2,3]",
  );
}

function findAllAnagramsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "sliding-window",
    "window",
    text("固定长度计数窗口", "Fixed-length Counting Window"),
    text("窗口长度始终等于 p 的长度，窗口计数和 p 的计数相等时记录左端点。", "The window length always equals p.length; record the left index when window counts equal pattern counts."),
    text("右端加入新字符，左端移除过期字符。", "Add the new right character and remove the expired left character."),
    "O(n * alphabet compare) time / O(alphabet) space",
    [
      {
        title: text("建立第一个长度为 3 的窗口", "Build the first length-3 window"),
        description: text('样例 s="cbaebabacd", p="abc"。窗口 "cba" 和 p 计数相同。', 'For s="cbaebabacd", p="abc". Window "cba" has the same counts as p.'),
        operation: text("window = Counter(s[0:3])", "window = Counter(s[0:3])"),
        decision: text("异位词只关心字符计数，不关心顺序。", "Anagrams depend on character counts, not order."),
        delta: text("记录起点 0。", "Record start 0."),
        chars: cells(["c", "b", "a", "e", "b", "a", "b", "a", "c", "d"], [0, 1, 2]),
        window: { start: 0, end: 2 },
        hashRows: [{ key: "a", value: "1", state: "match" }, { key: "b", value: "1", state: "match" }, { key: "c", value: "1", state: "match" }],
        result: "answer=[0]",
      },
      {
        title: text("窗口右移一格", "Slide by one position"),
        description: text("右端加入 e，左端移除 c，窗口变成 bae。", "Add e on the right and remove c on the left; window becomes bae."),
        operation: text("window[s[right]]++; window[s[right-len(p)]]--", "window[s[right]]++; window[s[right-len(p)]]--"),
        decision: text("窗口长度固定为 3。", "The window length stays 3."),
        delta: text("计数不匹配，不记录。", "Counts do not match, so do not record."),
        chars: cells(["c", "b", "a", "e", "b", "a", "b", "a", "c", "d"], [1, 2, 3], [0]),
        window: { start: 1, end: 3 },
        hashRows: [{ key: "a", value: "1" }, { key: "b", value: "1" }, { key: "e", value: "1", state: "active" }],
      },
      {
        title: text("再次命中 bac", "Match bac later"),
        description: text("窗口滑到下标 6..8 时是 bac，再次和 abc 计数相同。", "At indices 6..8 the window is bac, again matching abc counts."),
        operation: text("if window == need: answer.append(left)", "if window == need: answer.append(left)"),
        decision: text("左端点 6 是第二个异位词起点。", "Left index 6 is the second anagram start."),
        delta: text("答案变成 [0,6]。", "Answer becomes [0,6]."),
        chars: cells(["c", "b", "a", "e", "b", "a", "b", "a", "c", "d"], [6, 7, 8]),
        window: { start: 6, end: 8 },
        result: "[0,6]",
      },
    ],
    "cbaebabacd\nabc",
  );
}

function searchMatrixFlatCurated(problem: VisualProblem): AlgorithmVisualization {
  const matrix = [
    [1, 3, 5, 7],
    [10, 11, 16, 20],
    [23, 30, 34, 60],
  ];
  const grid = (states: Record<string, VisualCell["state"]>): VisualCell[][] => matrix.map((row, rowIndex) => row.map((value, colIndex) => ({
    value: String(value),
    state: states[`${rowIndex},${colIndex}`],
  })));
  const mutedFrom = (startIndex: number): Record<string, VisualCell["state"]> => {
    const states: Record<string, VisualCell["state"]> = {};
    for (let index = startIndex; index < 12; index += 1) {
      states[`${Math.floor(index / 4)},${index % 4}`] = "muted";
    }
    return states;
  };
  return makeCurated(
    problem,
    "binary-search",
    "binary",
    text("矩阵摊平成一维二分", "Flattened Matrix Binary Search"),
    text("把 m*n 矩阵看成一个长度为 m*n 的有序数组，mid 再映射回行列。", "Treat the m*n matrix as one sorted array and map mid back to row/col."),
    text("row = mid // cols，col = mid % cols。", "row = mid // cols and col = mid % cols."),
    "O(log(mn)) time / O(1) space",
    [
      {
        title: text("定义一维区间", "Define flattened range"),
        description: text("样例矩阵 3 行 4 列，虚拟下标范围是 0..11。", "The sample matrix has 3 rows and 4 columns, so virtual indices are 0..11."),
        operation: text("left=0, right=rows*cols-1", "left=0, right=rows*cols-1"),
        decision: text("矩阵每行递增且下一行首元素更大，才能这样摊平。", "Flattening works because rows are sorted and each next row starts larger."),
        delta: text("target=3。", "target=3."),
        grid: grid({}),
        variables: [{ name: "target", value: "3" }, { name: "left..right", value: "0..11" }],
      },
      {
        title: text("检查 mid 并换算坐标", "Check mid and map to coordinates"),
        description: text("mid=5 映射到 row=1,col=1，值为 11，比 3 大。", "mid=5 maps to row=1,col=1, value 11, which is greater than 3."),
        operation: text("value = matrix[mid // cols][mid % cols]", "value = matrix[mid // cols][mid % cols]"),
        decision: text("value 太大，保留左半边。", "value is too large, so keep the left half."),
        delta: text("right=4。", "right=4."),
        grid: grid({ ...mutedFrom(6), "1,1": "active" }),
        variables: [{ name: "mid", value: "5" }, { name: "(row,col)", value: "(1,1)" }, { name: "right", value: "4", changed: true }],
      },
      {
        title: text("继续检查 mid=2", "Continue with mid=2"),
        description: text("虚拟下标 2 对应值 5，仍然比 3 大，右边界收缩到 1。", "Flattened index 2 maps to 5, still greater than 3, so right shrinks to 1."),
        operation: text("mid=2 -> row=0,col=2", "mid=2 -> row=0,col=2"),
        decision: text("下标 2 及其右侧都不可能是答案。", "Index 2 and everything to its right cannot be the answer."),
        delta: text("right=1。", "right=1."),
        grid: grid({ ...mutedFrom(3), "0,2": "active" }),
        variables: [{ name: "mid", value: "2" }, { name: "(row,col)", value: "(0,2)" }],
      },
      {
        title: text("检查 mid=0", "Check mid=0"),
        description: text("虚拟下标 0 对应值 1，比 3 小，所以左边界右移。", "Flattened index 0 maps to 1, which is less than 3, so move left rightward."),
        operation: text("left = mid + 1", "left = mid + 1"),
        decision: text("值 1 太小，不可能是答案。", "Value 1 is too small, so it cannot be the answer."),
        delta: text("left=1。", "left=1."),
        grid: grid({ ...mutedFrom(3), "0,0": "done" }),
        variables: [{ name: "left", value: "1", changed: true }, { name: "right", value: "1" }],
      },
      {
        title: text("命中虚拟下标 1", "Hit flattened index 1"),
        description: text("虚拟下标 1 映射到 row=0,col=1，值正好是 3。", "Flattened index 1 maps to row=0,col=1, whose value is 3."),
        operation: text("value == target", "value == target"),
        decision: text("命中后返回 true。", "Return true when hit."),
        delta: text("搜索结束。", "Search ends."),
        grid: grid({ ...mutedFrom(2), "0,0": "done", "0,1": "match" }),
        result: "true",
      },
    ],
    "[[1,3,5,7],[10,11,16,20],[23,30,34,60]]\n3",
  );
}

function rotatedSearchCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "binary-search",
    "binary",
    text("旋转数组有序半边判断", "Find the Sorted Half"),
    text("每次二分至少有一半仍然有序，先判断 target 是否落在有序半边。", "At each step, at least one half is sorted; first decide whether target lies in that sorted half."),
    text("保留包含 target 的半边，否则丢弃它。", "Keep the half that can contain target; discard the other."),
    "O(log n) time / O(1) space",
    [
      {
        title: text("检查中点", "Check the middle"),
        description: text("样例 nums=[4,5,6,7,0,1,2], target=0。mid=3，值 7。", "For nums=[4,5,6,7,0,1,2], target=0. mid=3, value 7."),
        operation: text("nums[left] <= nums[mid]", "nums[left] <= nums[mid]"),
        decision: text("左半 [4,5,6,7] 有序，但 target=0 不在其中。", "Left half [4,5,6,7] is sorted, but target=0 is not inside it."),
        delta: text("丢弃左半，left=4。", "Discard left half, left=4."),
        array: cells([4, 5, 6, 7, 0, 1, 2], [0, 3, 6]),
        pointers: [{ index: 0, label: "L" }, { index: 3, label: "M" }, { index: 6, label: "R" }],
      },
      {
        title: text("在右半继续二分", "Continue in the right half"),
        description: text("新区间 [0,1,2] 有序，mid=5 的值是 1。target=0 在左侧。", "The new range [0,1,2] is sorted; mid=5 has value 1. target=0 is on the left."),
        operation: text("right = mid - 1", "right = mid - 1"),
        decision: text("target 落在有序半边 [0,1) 内。", "target lies in the sorted half [0,1)."),
        delta: text("right=4。", "right=4."),
        array: cells([4, 5, 6, 7, 0, 1, 2], [4, 5], [0, 1, 2, 3, 6]),
        pointers: [{ index: 4, label: "L" }, { index: 5, label: "M" }, { index: 4, label: "R" }],
      },
      {
        title: text("命中目标", "Find target"),
        description: text("mid=4，nums[4]=0，返回下标 4。", "mid=4, nums[4]=0, so return index 4."),
        operation: text("nums[mid] == target", "nums[mid] == target"),
        decision: text("旋转不会破坏“至少一半有序”的判断。", "Rotation does not break the fact that at least one half is sorted."),
        delta: text("返回 4。", "Return 4."),
        array: cells([4, 5, 6, 7, 0, 1, 2], [4]),
        result: "4",
      },
    ],
    "[4,5,6,7,0,1,2]\n0",
  );
}

function rotatedMinimumCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "binary-search",
    "binary",
    text("比较 mid 和右端找最小", "Compare Mid with Right Endpoint"),
    text("没有 target，只需要判断最小值在 mid 左侧还是右侧。", "There is no target; decide whether the minimum lies left or right of mid."),
    text("若 nums[mid] > nums[right]，最小值一定在右侧；否则在左侧含 mid。", "If nums[mid] > nums[right], the minimum is to the right; otherwise it is on the left including mid."),
    "O(log n) time / O(1) space",
    [
      {
        title: text("第一次比较", "First comparison"),
        description: text("样例 [3,4,5,1,2]。mid=2 值 5，right=4 值 2。", "For [3,4,5,1,2], mid=2 has 5 and right=4 has 2."),
        operation: text("nums[mid] > nums[right]", "nums[mid] > nums[right]"),
        decision: text("5 > 2，说明旋转断点在 mid 右侧。", "5 > 2 means the rotation break is to the right of mid."),
        delta: text("left=mid+1=3。", "left=mid+1=3."),
        array: cells([3, 4, 5, 1, 2], [2, 4]),
        pointers: [{ index: 0, label: "L" }, { index: 2, label: "M" }, { index: 4, label: "R" }],
      },
      {
        title: text("收缩到左侧含 mid", "Keep left including mid"),
        description: text("新区间 [1,2] 中，mid=3 值 1，小于 right=2。", "In range [1,2], mid=3 has 1, less than right=2."),
        operation: text("right = mid", "right = mid"),
        decision: text("最小值可能就是 mid，不能跳过。", "mid itself may be the minimum, so do not skip it."),
        delta: text("right=3。", "right=3."),
        array: cells([3, 4, 5, 1, 2], [3], [0, 1, 2, 4]),
        pointers: [{ index: 3, label: "L/M/R" }],
      },
      {
        title: text("left 与 right 相遇", "Left meets right"),
        description: text("相遇位置就是最小值下标。", "The meeting position is the minimum index."),
        operation: text("return nums[left]", "return nums[left]"),
        decision: text("区间中只剩一个候选。", "Only one candidate remains."),
        delta: text("返回 1。", "Return 1."),
        array: cells([3, 4, 5, 1, 2], [3]),
        result: "1",
      },
    ],
    "[3,4,5,1,2]",
  );
}

function partitionEqualSubsetCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("布尔背包找一半和", "Boolean Knapsack for Half Sum"),
    text("总和为偶数时，问题变成能否凑出 target=sum/2。", "When the total is even, the problem becomes whether target=sum/2 is reachable."),
    text("倒序更新 dp，避免同一个数在一轮里被重复使用。", "Update dp in descending order so the same number is not reused in one round."),
    "O(n * target) time / O(target) space",
    [
      {
        title: text("计算目标和", "Compute target sum"),
        description: text("样例 nums=[1,5,11,5]，总和 22，目标是 11。", "For nums=[1,5,11,5], total is 22 and target is 11."),
        operation: text("target = sum(nums) / 2", "target = sum(nums) / 2"),
        decision: text("如果总和是奇数，直接返回 false。", "If total is odd, return false immediately."),
        delta: text("dp[0]=T。", "dp[0]=T."),
        dp: [["T", "F", "F", "F", "F", "F", "F", "F", "F", "F", "F", "F"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
      },
      {
        title: text("处理数字 5", "Process number 5"),
        description: text("从右往左更新，dp[5] 可以由 dp[0] 转移得到。", "Update from right to left; dp[5] can be reached from dp[0]."),
        operation: text("dp[x] |= dp[x-5]", "dp[x] |= dp[x-5]"),
        decision: text("倒序保证这个 5 只用一次。", "Descending order ensures this 5 is used at most once."),
        delta: text("可达和包含 0、1、5、6。", "Reachable sums include 0, 1, 5, and 6."),
        dp: [["T", "T", "F", "F", "F", "T", "T", "F", "F", "F", "F", "F"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
        activeCell: { row: 0, col: 5 },
      },
      {
        title: text("目标 11 可达", "Target 11 becomes reachable"),
        description: text("处理数字 11 时，dp[11] 可以由 dp[0] 转移得到。", "When processing 11, dp[11] can be reached from dp[0]."),
        operation: text("dp[11] = true", "dp[11] = true"),
        decision: text("找到和为 11 的子集，就能把数组平分。", "A subset sum of 11 means the array can be split equally."),
        delta: text("返回 true。", "Return true."),
        dp: [["T", "T", "F", "F", "F", "T", "T", "F", "F", "F", "F", "T"]],
        dpCols: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
        activeCell: { row: 0, col: 11 },
        result: "true",
      },
    ],
    "[1,5,11,5]",
  );
}

function longestValidParenthesesCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "stack",
    "stack",
    text("下标栈和非法基准", "Index Stack with Invalid Baseline"),
    text("栈保存左括号下标和最近非法右括号基准，用下标差计算有效长度。", "The stack stores opening indices and the latest invalid right-parenthesis baseline; lengths come from index differences."),
    text("栈底基准让从开头开始的合法段也能被正确计算。", "The baseline at the bottom lets valid ranges from the start be measured correctly."),
    "O(n) time / O(n) space",
    [
      {
        title: text("放入初始基准 -1", "Push initial baseline -1"),
        description: text('样例 s=")()())"。-1 表示当前合法段之前的位置。', 'For s=")()())", -1 marks the position before the current valid segment.'),
        operation: text("stack = [-1]", "stack = [-1]"),
        decision: text("后续长度用 index - stack[-1]。", "Later lengths use index - stack[-1]."),
        delta: text("best=0。", "best=0."),
        chars: cells([")", "(", ")", "(", ")", ")"]),
        stack: [{ index: -1, value: "-1", state: "active" }],
      },
      {
        title: text("遇到非法右括号，更新基准", "Invalid right parenthesis updates baseline"),
        description: text("第 0 位是右括号，弹出后栈空，所以把 0 作为新基准。", "At index 0, a right parenthesis pops the stack empty, so index 0 becomes the new baseline."),
        operation: text("stack.pop(); if empty push index", "stack.pop(); if empty push index"),
        decision: text("合法子串不能跨过这个非法右括号。", "A valid substring cannot cross this invalid right parenthesis."),
        delta: text("stack=[0]。", "stack=[0]."),
        chars: cells([")", "(", ")", "(", ")", ")"], [0]),
        stack: [{ index: 0, value: "0", state: "active" }],
      },
      {
        title: text("匹配后用下标差更新长度", "After a match, update by index difference"),
        description: text("下标 2 的右括号匹配下标 1 的左括号，弹出后栈顶是 0，长度 2-0=2。", "The right parenthesis at index 2 matches index 1; after popping, stack top is 0, so length is 2-0=2."),
        operation: text("best = max(best, i - stack[-1])", "best = max(best, i - stack[-1])"),
        decision: text("栈顶基准是当前合法段左边界的前一位。", "The stack top is the position before the current valid segment."),
        delta: text("best=2。", "best=2."),
        chars: cells([")", "(", ")", "(", ")", ")"], [1, 2], [0]),
        stack: [{ index: 0, value: "0" }],
        variables: [{ name: "best", value: "2", changed: true }],
      },
      {
        title: text("连续匹配得到更长答案", "Consecutive matches build a longer answer"),
        description: text("下标 4 再匹配一对，弹出后仍以 0 为基准，长度 4-0=4。", "Index 4 matches another pair; after popping, baseline remains 0, so length is 4-0=4."),
        operation: text("best = max(2, 4 - 0)", "best = max(2, 4 - 0)"),
        decision: text("连续合法段会自然合并。", "Consecutive valid segments merge naturally."),
        delta: text("返回 4。", "Return 4."),
        chars: cells([")", "(", ")", "(", ")", ")"], [1, 2, 3, 4], [0, 5]),
        result: "answer = 4",
      },
    ],
    ")()())",
  );
}

function pathSumCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("树上前缀和回溯", "Tree Prefix Sum Backtracking"),
    text("DFS 维护根到当前节点的前缀和计数，统计以当前节点结尾的目标路径。", "DFS maintains counts of root-to-current prefix sums and counts target paths ending at the current node."),
    text("离开节点时撤销当前前缀计数，避免污染兄弟分支。", "Remove the current prefix count when leaving a node so sibling branches are not polluted."),
    "O(n) time / O(height) space",
    [
      {
        title: text("初始化空前缀", "Initialize empty prefix"),
        description: text("target=8，counts[0]=1 表示从根开始的路径也可以被统计。", "With target=8, counts[0]=1 lets paths starting at the root be counted."),
        operation: text("counts = {0: 1}", "counts = {0: 1}"),
        decision: text("当前前缀 cur 如果满足 cur-target=0，就是一条从根开始的路径。", "If cur-target=0, the path starts at the root."),
        delta: text("开始 DFS。", "Start DFS."),
        hashRows: [{ key: "0", value: "1", state: "active" }],
      },
      {
        title: text("访问节点 10 和 5", "Visit nodes 10 and 5"),
        description: text("到节点 5 时，当前前缀和 cur=15，需要查找 cur-target=7。", "At node 5, current prefix cur=15; look for cur-target=7."),
        operation: text("answer += counts[cur - target]", "answer += counts[cur - target]"),
        decision: text("历史前缀 7 不存在，所以没有以 5 结尾的目标路径。", "Prefix 7 does not exist, so no target path ends at 5."),
        delta: text("把前缀 15 加入 counts。", "Add prefix 15 to counts."),
        grid: [[{ value: "10", state: "done" }], [{ value: "5", state: "active" }, { value: "-3" }]],
        hashRows: [{ key: "0", value: "1" }, { key: "10", value: "1" }, { key: "15", value: "1", state: "active" }],
      },
      {
        title: text("在节点 3 发现路径 5->3", "Node 3 finds path 5->3"),
        description: text("到 3 时 cur=18，cur-target=10，而前缀 10 出现过一次。", "At node 3, cur=18 and cur-target=10, which has appeared once."),
        operation: text("answer += counts[10]", "answer += counts[10]"),
        decision: text("从前缀 10 之后到当前节点的路径和为 8。", "The path after prefix 10 to the current node sums to 8."),
        delta: text("answer: 0 -> 1。", "answer: 0 -> 1."),
        grid: [[{ value: "10", state: "done" }], [{ value: "5", state: "done" }, { value: "-3" }], [{ value: "3", state: "active" }, { value: "2" }]],
        hashRows: [{ key: "10", value: "1", state: "match" }, { key: "18", value: "1", state: "active" }],
        variables: [{ name: "answer", value: "1", changed: true }],
      },
      {
        title: text("回溯撤销当前前缀", "Backtrack and remove current prefix"),
        description: text("离开节点 3 时，counts[18] 要减回去，兄弟分支不能使用这条路径。", "When leaving node 3, decrement counts[18] so sibling branches cannot use this path."),
        operation: text("counts[cur]--", "counts[cur]--"),
        decision: text("前缀计数只描述当前 DFS 路径。", "Prefix counts describe only the current DFS path."),
        delta: text("继续搜索后最终答案为 3。", "After the full search, the final answer is 3."),
        hashRows: [{ key: "0", value: "1" }, { key: "10", value: "1" }, { key: "15", value: "1" }],
        result: "answer = 3",
      },
    ],
    "[10,5,-3,3,2,null,11,3,-2,null,1]\n8",
  );
}

function flattenTreeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("反向先序重连右链", "Reverse Preorder Rewires Right Chain"),
    text("当前官方解法按右、左、根的反向先序 DFS，用 prev 把节点接成前序右链。", "The current official solution runs reverse preorder, right-left-root, and uses prev to build the preorder right chain."),
    text("处理节点时，让 node.right 指向已经处理好的 prev，并清空 node.left。", "When processing a node, set node.right to the processed prev and clear node.left."),
    "O(n) time / O(height) recursion space",
    [
      {
        title: text("先处理右侧和左侧", "Process right and left first"),
        description: text("样例 [1,2,5,3,4,null,6] 的前序结果应为 1,2,3,4,5,6。反向处理从尾部开始接。", "For [1,2,5,3,4,null,6], preorder should be 1,2,3,4,5,6. Reverse processing links from the tail."),
        operation: text("dfs(node.right); dfs(node.left)", "dfs(node.right); dfs(node.left)"),
        decision: text("先处理后面的节点，prev 才能代表当前节点右边应该接的链。", "Process later preorder nodes first so prev is the chain that should follow current."),
        delta: text("prev 初始为 null。", "prev starts as null."),
        grid: [[{ value: "1" }], [{ value: "2" }, { value: "5" }], [{ value: "3" }, { value: "4" }, { value: "6" }]],
      },
      {
        title: text("把 6 接到链尾", "Attach 6 as the tail"),
        description: text("访问 6 时，prev=null，所以 6.right=null，prev 更新为 6。", "At node 6, prev=null, so 6.right=null and prev becomes 6."),
        operation: text("node.right = prev; node.left = null; prev = node", "node.right = prev; node.left = null; prev = node"),
        decision: text("每个节点都会变成只有 right 指针的链表节点。", "Every node becomes a right-only list node."),
        delta: text("prev=6。", "prev=6."),
        array: cells(["6"], [0]),
        variables: [{ name: "prev", value: "6", changed: true }],
      },
      {
        title: text("处理 5 后接到 6 前面", "Process 5 before 6"),
        description: text("回到 5 时，让 5.right 指向 prev=6，然后 prev=5。", "At node 5, set 5.right to prev=6, then prev=5."),
        operation: text("5.right = 6; 5.left = null", "5.right = 6; 5.left = null"),
        decision: text("这正是前序链中 5 后面跟 6。", "This matches the preorder chain where 5 is followed by 6."),
        delta: text("当前右链是 5 -> 6。", "Current right chain is 5 -> 6."),
        array: cells(["5", "6"], [0], [1]),
        variables: [{ name: "prev", value: "5", changed: true }],
      },
      {
        title: text("最终接成完整前序链", "Finish the full preorder chain"),
        description: text("继续处理 4、3、2、1，最终所有 left 都为 null，right 串成前序。", "Continue with 4,3,2,1; every left becomes null and right pointers form preorder."),
        operation: text("repeat reverse preorder rewiring", "repeat reverse preorder rewiring"),
        decision: text("反向先序保证当前节点右侧已经是正确后缀。", "Reverse preorder guarantees the correct suffix is already built."),
        delta: text("结果是 1->2->3->4->5->6。", "Result is 1->2->3->4->5->6."),
        array: cells([1, 2, 3, 4, 5, 6], [], [0, 1, 2, 3, 4, 5]),
        result: "[1,2,3,4,5,6]",
      },
    ],
    "[1,2,5,3,4,null,6]",
  );
}

function linkedListCycleCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("Floyd 快慢指针判环", "Floyd Slow/Fast Cycle Detection"),
    text("slow 每次走一步，fast 每次走两步；如果有环，fast 会在环内追上 slow。", "slow moves one step and fast moves two; if a cycle exists, fast eventually catches slow inside it."),
    text("fast 或 fast.next 为空表示链表走到尾部，没有环。", "If fast or fast.next becomes null, the list ends and there is no cycle."),
    "O(n) time / O(1) space",
    [
      {
        title: text("两个指针从头开始", "Start both pointers at head"),
        description: text("样例链表 3->2->0->-4，并且 -4 指回 2。", "The sample list is 3->2->0->-4, and -4 points back to 2."),
        operation: text("slow=head; fast=head", "slow=head; fast=head"),
        decision: text("快指针每轮多走一步，用来检测是否进入环。", "The fast pointer walks one extra step per round to detect a cycle."),
        delta: text("slow=3，fast=3。", "slow=3, fast=3."),
        array: cells(["3", "2", "0", "-4"], [0]),
        pointers: [{ index: 0, label: "slow/fast" }],
      },
      {
        title: text("一慢两快推进", "Move one slow and two fast"),
        description: text("一轮后 slow 到 2，fast 到 0；再推进后 slow 到 0，fast 回到 2。", "After one round slow reaches 2 and fast reaches 0; after another, slow reaches 0 and fast loops to 2."),
        operation: text("slow=slow.next; fast=fast.next.next", "slow=slow.next; fast=fast.next.next"),
        decision: text("如果没有环，fast 会先遇到 null。", "Without a cycle, fast would hit null first."),
        delta: text("指针都在环内。", "Both pointers are inside the cycle."),
        array: cells(["3", "2", "0", "-4"], [1, 2], [0]),
        pointers: [{ index: 2, label: "slow" }, { index: 1, label: "fast" }],
      },
      {
        title: text("相遇说明有环", "Meeting means cycle exists"),
        description: text("继续推进后 slow 和 fast 在 -4 相遇，返回 true。", "Continuing the walk makes slow and fast meet at -4, so return true."),
        operation: text("if slow is fast: return true", "if slow is fast: return true"),
        decision: text("只有同一个节点引用相遇才算，不是值相同。", "They must meet at the same node reference, not merely equal values."),
        delta: text("检测到环。", "Cycle detected."),
        array: cells(["3", "2", "0", "-4"], [3]),
        pointers: [{ index: 3, label: "slow/fast" }],
        result: "true",
      },
    ],
    "[3,2,0,-4]\n1",
  );
}

function linkedListCycleEntryCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("Floyd 定位环入口", "Floyd Finds the Cycle Entry"),
    text("先让快慢指针在环内相遇，再从 head 和相遇点同步走到入口。", "First make slow and fast meet inside the cycle, then walk from head and the meeting point together to the entry."),
    text("同步阶段两个指针每次都走一步，相遇处就是环入口。", "During the second phase both pointers move one step; their meeting point is the cycle entry."),
    "O(n) time / O(1) space",
    [
      {
        title: text("第一阶段先相遇", "Phase one meets inside the cycle"),
        description: text("用 slow/fast 一慢两快移动，确认有环并得到相遇点。", "Move slow/fast at one/two steps to confirm a cycle and get a meeting point."),
        operation: text("while slow is not fast: move slow/fast", "while slow is not fast: move slow/fast"),
        decision: text("相遇点不一定是入口。", "The meeting point is not necessarily the entry."),
        delta: text("meeting=-4。", "meeting=-4."),
        array: cells(["3", "2", "0", "-4"], [3]),
        pointers: [{ index: 3, label: "meet" }],
      },
      {
        title: text("一个指针回到 head", "Reset one pointer to head"),
        description: text("cur 从 head=3 出发，slow 留在相遇点 -4。", "cur starts from head=3 while slow remains at meeting point -4."),
        operation: text("cur = head", "cur = head"),
        decision: text("Floyd 定理保证二者同步走会在入口相遇。", "Floyd's theorem guarantees they meet at the entry when walking together."),
        delta: text("cur=3，slow=-4。", "cur=3, slow=-4."),
        array: cells(["3", "2", "0", "-4"], [0, 3]),
        pointers: [{ index: 0, label: "cur" }, { index: 3, label: "slow" }],
      },
      {
        title: text("同步前进到入口", "Walk together to the entry"),
        description: text("cur 走到 2，slow 也从 -4 指回 2；入口是节点 2。", "cur moves to 2, and slow follows -4's next back to 2; the entry is node 2."),
        operation: text("cur=cur.next; slow=slow.next", "cur=cur.next; slow=slow.next"),
        decision: text("返回入口节点，不只是布尔值。", "Return the entry node, not just a boolean."),
        delta: text("返回下标 1。", "Return index 1."),
        array: cells(["3", "2", "0", "-4"], [1]),
        pointers: [{ index: 1, label: "entry" }],
        result: "1",
      },
    ],
    "[3,2,0,-4]\n1",
  );
}

function intersectionLinkedListsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("双指针换头对齐长度", "Two Pointers Switch Heads to Align Lengths"),
    text("指针 A 走完链表 A 后切到 B，指针 B 走完 B 后切到 A；总路程相同。", "Pointer A switches to list B after list A, and pointer B switches to list A after list B; total travel length becomes equal."),
    text("若有共享尾部，两个指针会在交点节点引用相遇。", "If there is a shared tail, both pointers meet at the intersection node reference."),
    "O(m+n) time / O(1) space",
    [
      {
        title: text("两个指针分别从两条链开始", "Start from both list heads"),
        description: text("A 链是 4->1->8->4->5，B 链是 5->6->1->8->4->5，共享尾部从 8 开始。", "List A is 4->1->8->4->5, list B is 5->6->1->8->4->5, sharing the tail from 8."),
        operation: text("pa=headA; pb=headB", "pa=headA; pb=headB"),
        decision: text("比较的是节点身份，不是节点值。", "Compare node identity, not node value."),
        delta: text("pa=4，pb=5。", "pa=4, pb=5."),
        array: cells(["A4", "A1", "8", "4", "5", "B5", "B6", "B1"], [0, 5]),
      },
      {
        title: text("走到尾部后切换链表", "Switch lists at the end"),
        description: text("pa 走完 A 后去 B，pb 走完 B 后去 A，抵消长度差。", "pa goes to B after A, and pb goes to A after B, cancelling the length difference."),
        operation: text("p = p.next ?? otherHead", "p = p.next ?? otherHead"),
        decision: text("两者都走 m+n 步，所以会对齐共享尾部。", "Both walk m+n steps, so the shared tail aligns."),
        delta: text("指针逐渐同步到共享节点。", "Pointers become aligned at the shared nodes."),
        array: cells(["A4", "A1", "8", "4", "5", "B5", "B6", "B1"], [2, 7]),
      },
      {
        title: text("在共享节点相遇", "Meet at the shared node"),
        description: text("两个指针第一次相同的节点是值为 8 的共享节点。", "The first identical node is the shared node with value 8."),
        operation: text("while pa is not pb", "while pa is not pb"),
        decision: text("如果无交点，二者会同时变成 null。", "If there is no intersection, both become null together."),
        delta: text("返回交点值 8。", "Return intersection value 8."),
        array: cells(["4", "1", "8", "4", "5"], [2]),
        result: "8",
      },
    ],
    "[4,1,8,4,5]\n[5,6,1,8,4,5]",
  );
}

function copyRandomListCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "hash",
    text("克隆映射连接 next/random", "Clone Map Connects next/random"),
    text("第一遍为每个原节点创建克隆节点，第二遍用映射连接 next 和 random。", "First create a clone for every original node; then use the map to connect next and random."),
    text("random 可能指向任意节点或 null，所以必须通过原节点到克隆节点的映射查找。", "random may point to any node or null, so it must be resolved through the original-to-clone map."),
    "O(n) time / O(n) space",
    [
      {
        title: text("第一遍创建克隆节点", "First pass creates clones"),
        description: text("对每个原节点只复制值，不急着连边。", "Copy only values for each original node; do not connect edges yet."),
        operation: text("clones[old] = Node(old.val)", "clones[old] = Node(old.val)"),
        decision: text("先保证每个 random 目标都有对应克隆。", "Ensure every random target has a clone before wiring."),
        delta: text("建立 old -> clone 映射。", "Build old -> clone mapping."),
        hashRows: [{ key: "old 7", value: "clone 7", state: "active" }, { key: "old 13", value: "clone 13" }],
      },
      {
        title: text("第二遍连接 next", "Second pass connects next"),
        description: text("clone.next 指向 old.next 的克隆节点。", "clone.next points to the clone of old.next."),
        operation: text("clones[old].next = clones.get(old.next)", "clones[old].next = clones.get(old.next)"),
        decision: text("克隆链不能指回原链。", "The cloned list must not point back into the original list."),
        delta: text("next 结构复制完成。", "next structure is copied."),
        array: cells(["7'", "13'", "11'", "10'", "1'"], [1]),
      },
      {
        title: text("连接 random 指针", "Connect random pointers"),
        description: text("如果 old.random 指向原节点 7，clone.random 就指向克隆 7。", "If old.random points to original 7, clone.random points to cloned 7."),
        operation: text("clone.random = clones.get(old.random)", "clone.random = clones.get(old.random)"),
        decision: text("random 为 null 时映射结果也是 null。", "When random is null, the mapped result is also null."),
        delta: text("得到深拷贝链表。", "The deep copy is complete."),
        hashRows: [{ key: "13.random", value: "clone 7", state: "match" }, { key: "1.random", value: "clone 7" }],
        result: "deep copy",
      },
    ],
    "[[7,null],[13,0],[11,4],[10,2],[1,0]]",
  );
}

function decodeStringCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "stack",
    "stack",
    text("前缀和重复次数栈", "Stack of Prefix and Repeat Count"),
    text("遇到 `[` 时保存当前前缀和重复次数；遇到 `]` 时弹出并拼接重复片段。", "On `[`, store the current prefix and repeat count; on `]`, pop and append the repeated segment."),
    text("number 负责累积多位数字，current 保存当前括号层字符串。", "number accumulates multi-digit counts, and current stores the string at the current nesting level."),
    "O(output length) time / O(depth) space",
    [
      {
        title: text("读到数字和左括号", "Read count and opening bracket"),
        description: text('样例 "3[a2[c]]"。读到 3 后遇到 `[`，保存外层前缀和次数。', 'For "3[a2[c]]", after reading 3 and `[`, store the outer prefix and count.'),
        operation: text("stack.push((current, number))", "stack.push((current, number))"),
        decision: text("进入新括号层后 current 清空，number 归零。", "Entering a new bracket level clears current and resets number."),
        delta: text("stack=[('',3)]。", "stack=[('',3)]."),
        chars: cells(["3", "[", "a", "2", "[", "c", "]", "]"], [0, 1]),
        stack: [{ index: 0, value: "('',3)", state: "active" }],
      },
      {
        title: text("处理嵌套括号", "Handle nested bracket"),
        description: text("读到 a2[ 时，保存前缀 a 和重复次数 2。", "At a2[, store prefix a and repeat count 2."),
        operation: text("stack.push(('a',2))", "stack.push(('a',2))"),
        decision: text("内层完成后要拼回这个前缀后面。", "The inner result will be appended after this prefix."),
        delta: text("stack=[('',3),('a',2)]。", "stack=[('',3),('a',2)]."),
        chars: cells(["3", "[", "a", "2", "[", "c", "]", "]"], [2, 3, 4]),
        stack: [{ index: 0, value: "('',3)" }, { index: 1, value: "('a',2)", state: "active" }],
      },
      {
        title: text("右括号触发拼接", "Closing bracket expands a segment"),
        description: text("先把内层 c 重复 2 次得到 cc，再拼回前缀 a 得到 acc；外层再重复 3 次。", "First repeat inner c twice into cc, append it after prefix a to get acc, then repeat the outer layer three times."),
        operation: text("current = prefix + current * repeat", "current = prefix + current * repeat"),
        decision: text("每个 `]` 只结算当前最内层。", "Each `]` resolves only the innermost level."),
        delta: text("返回 accaccacc。", "Return accaccacc."),
        chars: cells(["3", "[", "a", "2", "[", "c", "]", "]"], [], [0, 1, 2, 3, 4, 5, 6, 7]),
        result: "accaccacc",
      },
    ],
    "3[a2[c]]",
  );
}

function partitionLabelsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "greedy",
    "scan",
    text("最后出现位置闭合片段", "Close Partitions by Last Occurrence"),
    text("先记录每个字符最后出现位置，扫描时维护当前片段必须覆盖到的最远下标。", "Record each character's last occurrence, then scan while maintaining the farthest index the current partition must cover."),
    text("当扫描下标到达 end，当前片段内字符不会再出现在后面，可以切分。", "When the scan index reaches end, no character in the partition appears later, so cut."),
    "O(n) time / O(alphabet) space",
    [
      {
        title: text("记录最后出现位置", "Record last occurrence"),
        description: text('样例 "ababcbacadefegdehijhklij"。a 最后在 8，b 最后在 5。', 'For "ababcbacadefegdehijhklij", a last appears at 8 and b at 5.'),
        operation: text("last[char] = index", "last[char] = index"),
        decision: text("片段必须覆盖其中所有字符的最后位置。", "A partition must cover the last positions of all its characters."),
        delta: text("准备扫描并维护 end。", "Prepare to scan and maintain end."),
        hashRows: [{ key: "a", value: "8", state: "active" }, { key: "b", value: "5" }, { key: "c", value: "7" }],
      },
      {
        title: text("扫描当前片段", "Scan the current partition"),
        description: text("从下标 0 开始，遇到 a 把 end 扩到 8；后续 b/c 的最后位置都不超过 8。", "Starting at index 0, a extends end to 8; later b/c last positions are not beyond 8."),
        operation: text("end = max(end, last[s[i]])", "end = max(end, last[s[i]])"),
        decision: text("end 之前不能切分，否则 a 会跨片段。", "Cannot cut before end, or a would cross partitions."),
        delta: text("当前片段边界 end=8。", "Current partition boundary is end=8."),
        chars: cells(["a", "b", "a", "b", "c", "b", "a", "c", "a"], [0, 8]),
        window: { start: 0, end: 8 },
      },
      {
        title: text("到达 end 后切分", "Cut when index reaches end"),
        description: text("扫描到 8 时，第一段长度是 9。", "At index 8, the first partition length is 9."),
        operation: text("answer.push(end - start + 1)", "answer.push(end - start + 1)"),
        decision: text("这一段中的字符都不会再出现在后面。", "No character in this segment appears later."),
        delta: text("最终答案 [9,7,8]。", "Final answer [9,7,8]."),
        result: "[9,7,8]",
      },
    ],
    "ababcbacadefegdehijhklij",
  );
}

function courseScheduleCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "topological-sort",
    "topological",
    text("课程入度拓扑", "Course Indegree Topological Sort"),
    text("边方向是 prerequisite -> course；入度为 0 的课程可以先学。", "Edges point prerequisite -> course; zero-indegree courses can be taken first."),
    text("能处理完所有课程则无环，否则存在循环依赖。", "If all courses are processed there is no cycle; otherwise a cycle remains."),
    "O(courses + prerequisites)",
    [
      {
        title: text("建立课程依赖边", "Build prerequisite edges"),
        description: text("样例 numCourses=2, prerequisites=[[1,0]]，表示先学 0 才能学 1。", "For numCourses=2, prerequisites=[[1,0]], course 0 must come before 1."),
        operation: text("add edge 0 -> 1; indegree[1]++", "add edge 0 -> 1; indegree[1]++"),
        decision: text("边方向不能画反。", "The edge direction must not be reversed."),
        delta: text("indegree=[0,1]。", "indegree=[0,1]."),
        topo: { nodes: [{ id: "0", indegree: "0", state: "active" }, { id: "1", indegree: "1" }], edges: [{ from: "0", to: "1", state: "active" }], queue: [], order: [] },
      },
      {
        title: text("入度 0 课程入队", "Queue zero-indegree courses"),
        description: text("课程 0 没有前置要求，可以先学。", "Course 0 has no prerequisites and can be taken first."),
        operation: text("queue=[0]", "queue=[0]"),
        decision: text("入度非 0 的课程不能提前学习。", "A non-zero-indegree course cannot be taken yet."),
        delta: text("queue=[0]。", "queue=[0]."),
        topo: { nodes: [{ id: "0", indegree: "0", state: "active" }, { id: "1", indegree: "1" }], edges: [{ from: "0", to: "1" }], queue: ["0"], order: [] },
      },
      {
        title: text("学习 0 后释放 1", "Taking 0 releases 1"),
        description: text("弹出 0 后，1 的入度从 1 降到 0，进入队列。", "After popping 0, course 1's indegree drops from 1 to 0 and enters the queue."),
        operation: text("pop 0; indegree[1]--", "pop 0; indegree[1]--"),
        decision: text("处理数量等于课程数，返回 true。", "Processed count equals course count, so return true."),
        delta: text("order=[0,1]。", "order=[0,1]."),
        topo: { nodes: [{ id: "0", indegree: "0", state: "done" }, { id: "1", indegree: "0", state: "done" }], edges: [{ from: "0", to: "1", state: "done" }], queue: [], order: ["0", "1"] },
        result: "true",
      },
    ],
    "2\n[[1,0]]",
  );
}

function trieCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "arrays",
    "design",
    text("字符路径 + 终止标记", "Character Path with Terminal Marker"),
    text("Trie 每条边是一个字符；search 必须走到终止标记，startsWith 只需要路径存在。", "Each Trie edge is a character; search must reach a terminal marker, while startsWith only needs the path to exist."),
    text("节点本身代表前缀状态，终止标记区分完整单词和普通前缀。", "A node represents a prefix state, and the terminal marker distinguishes complete words from prefixes."),
    "O(word length) per operation",
    [
      {
        title: text("插入 apple", "Insert apple"),
        description: text("逐字符创建 a->p->p->l->e 路径。", "Create the path a->p->p->l->e character by character."),
        operation: text("node = node.children[ch]", "node = node.children[ch]"),
        decision: text("缺少字符边时新建节点。", "Create a node when the character edge is missing."),
        delta: text("在 e 节点标记 isWord=true。", "Mark isWord=true at the e node."),
        array: cells(["a", "p", "p", "l", "e", "#"], [5]),
      },
      {
        title: text("search('app') 失败", "search('app') fails"),
        description: text("app 路径存在，但最后节点没有终止标记。", "The app path exists, but the final node is not terminal."),
        operation: text("return node.isWord", "return node.isWord"),
        decision: text("完整单词查询必须命中终止标记。", "Full-word search must hit the terminal marker."),
        delta: text("返回 false。", "Return false."),
        array: cells(["a", "p", "p"], [2]),
        result: "false",
      },
      {
        title: text("startsWith('app') 成功", "startsWith('app') succeeds"),
        description: text("前缀查询只要求路径存在，不要求终止标记。", "Prefix query only requires the path to exist, not a terminal marker."),
        operation: text("return path exists", "return path exists"),
        decision: text("app 是 apple 的前缀。", "app is a prefix of apple."),
        delta: text("返回 true。", "Return true."),
        array: cells(["a", "p", "p"], [0, 1, 2]),
        result: "true",
      },
    ],
    '["Trie","insert","search","startsWith"]',
  );
}

function validateBstCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("递归上下界校验", "Recursive Lower/Upper Bounds"),
    text("每个节点必须严格落在祖先传下来的开区间 (low, high) 内。", "Each node must lie strictly inside the open interval (low, high) passed down by ancestors."),
    text("左子树上界变成当前值，右子树下界变成当前值。", "The left subtree gets current value as upper bound; the right subtree gets it as lower bound."),
    "O(n) time / O(height) space",
    [
      {
        title: text("根节点没有边界", "Root has no finite bounds"),
        description: text("根 5 必须在 (-inf, inf) 内。", "Root 5 must be inside (-inf, inf)."),
        operation: text("dfs(node, low, high)", "dfs(node, low, high)"),
        decision: text("5 合法，继续检查子树。", "5 is valid, continue to children."),
        delta: text("左界/右界传给孩子。", "Pass updated bounds to children."),
        grid: [[{ value: "5", state: "active" }], [{ value: "1" }, { value: "7" }]],
        variables: [{ name: "bounds", value: "(-inf, inf)" }],
      },
      {
        title: text("左子树收紧上界", "Left subtree tightens upper bound"),
        description: text("左孩子 1 必须在 (-inf,5) 内。", "Left child 1 must be inside (-inf,5)."),
        operation: text("dfs(left, low, node.val)", "dfs(left, low, node.val)"),
        decision: text("左子树所有值都必须小于 5。", "Every value in the left subtree must be less than 5."),
        delta: text("1 合法。", "1 is valid."),
        grid: [[{ value: "5", state: "done" }], [{ value: "1", state: "active" }, { value: "7" }]],
        variables: [{ name: "bounds", value: "(-inf, 5)" }],
      },
      {
        title: text("右子树收紧下界", "Right subtree tightens lower bound"),
        description: text("右孩子 7 必须在 (5,inf) 内；如果出现 4 就会失败。", "Right child 7 must be inside (5,inf); a value 4 here would fail."),
        operation: text("low < node.val < high", "low < node.val < high"),
        decision: text("严格不等，重复值不合法。", "The comparison is strict; duplicate values are invalid."),
        delta: text("整棵树合法。", "The whole tree is valid."),
        grid: [[{ value: "5", state: "done" }], [{ value: "1", state: "done" }, { value: "7", state: "active" }]],
        result: "true",
      },
    ],
    "[5,1,7]",
  );
}

function treeMaxPathCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("单侧贡献与拐弯路径", "One-side Gain and Split Path"),
    text("DFS 返回能向父节点延伸的单侧最大贡献；节点处用 left+val+right 更新全局答案。", "DFS returns the best one-side gain extendable to the parent; each node updates the global answer with left+val+right."),
    text("负贡献按 0 丢弃，避免拖累路径。", "Negative gains are clamped to 0 so they do not hurt the path."),
    "O(n) time / O(height) space",
    [
      {
        title: text("叶子贡献", "Leaf contribution"),
        description: text("叶子 15 和 7 的贡献分别是 15、7。", "Leaf gains for 15 and 7 are 15 and 7."),
        operation: text("gain = node.val + max(leftGain, rightGain)", "gain = node.val + max(leftGain, rightGain)"),
        decision: text("叶子没有孩子，直接返回自身值。", "A leaf has no children, so it returns its own value."),
        delta: text("leftGain=15, rightGain=7。", "leftGain=15, rightGain=7."),
        grid: [[{ value: "-10" }], [{ value: "9" }, { value: "20" }], [{ value: "15", state: "active" }, { value: "7", state: "active" }]],
      },
      {
        title: text("在 20 处允许拐弯", "Node 20 can form a split path"),
        description: text("路径 15->20->7 的和是 42，用来更新全局 best。", "Path 15->20->7 sums to 42 and updates global best."),
        operation: text("best=max(best, left+node+right)", "best=max(best, left+node+right)"),
        decision: text("拐弯路径不能继续向父节点延伸，只用于更新答案。", "A split path cannot be extended to the parent; it only updates the answer."),
        delta: text("best=42。", "best=42."),
        grid: [[{ value: "-10" }], [{ value: "9" }, { value: "20", state: "active" }], [{ value: "15", state: "done" }, { value: "7", state: "done" }]],
        variables: [{ name: "best", value: "42", changed: true }],
      },
      {
        title: text("向父节点只返回单侧贡献", "Return only one-side gain upward"),
        description: text("20 向 -10 返回 20+max(15,7)=35，而不是 42。", "Node 20 returns 20+max(15,7)=35 to -10, not 42."),
        operation: text("return node.val + max(leftGain, rightGain)", "return node.val + max(leftGain, rightGain)"),
        decision: text("父路径只能接一条子链，不能同时接左右两边。", "A parent path can extend through only one child chain, not both."),
        delta: text("最终答案仍是 42。", "Final answer remains 42."),
        result: "42",
      },
    ],
    "[-10,9,20,null,null,15,7]",
  );
}

function generateParenthesesCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "backtracking",
    "backtracking",
    text("open/close 计数回溯", "Backtracking with Open/Close Counts"),
    text("只有 open<n 才能放左括号，只有 close<open 才能放右括号。", "Add `(` only when open<n, and add `)` only when close<open."),
    text("任意前缀中右括号数量不能超过左括号数量。", "In every prefix, close count cannot exceed open count."),
    "Catalan-sized search",
    [
      {
        title: text("先放左括号", "Place an opening bracket"),
        description: text("n=3，空前缀只能先放 `(`。", "For n=3, the empty prefix can only start with `(`."),
        operation: text("path += '('; open++", "path += '('; open++"),
        decision: text("open 还小于 n。", "open is still less than n."),
        delta: text("path='('。", "path='('."),
        chars: cells(["("], [0]),
        variables: [{ name: "open", value: "1" }, { name: "close", value: "0" }],
      },
      {
        title: text("合法时才能放右括号", "Add closing bracket only when valid"),
        description: text("当前 open=2, close=1，可以放右括号；如果 close==open 就不能放。", "When open=2 and close=1, a closing bracket is allowed; if close==open it is not."),
        operation: text("if close < open: path += ')'", "if close < open: path += ')'"),
        decision: text("保证每个前缀都可被补成合法括号串。", "This keeps every prefix extendable to a valid string."),
        delta: text("path='(())'。", "path='(())'."),
        chars: cells(["(", "(", ")", ")"], [3]),
        variables: [{ name: "open", value: "2" }, { name: "close", value: "2" }],
      },
      {
        title: text("长度达到 2n 时记录", "Record when length reaches 2n"),
        description: text("当 open=close=3，当前 path 是一个完整答案。", "When open=close=3, the current path is a complete answer."),
        operation: text("if path.length == 2*n: answer.push(path)", "if path.length == 2*n: answer.push(path)"),
        decision: text("回溯会撤销最后一步并尝试其他合法分支。", "Backtracking undoes the last step and tries other valid branches."),
        delta: text("答案包含 ((()))、(()()) 等。", "Answers include ((())) and (()())."),
        result: "5 strings for n=3",
      },
    ],
    "3",
  );
}

function wordSearchCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "backtracking",
    "grid",
    text("网格 DFS 匹配单词", "Grid DFS Matches the Word"),
    text("从每个可能起点开始 DFS，每一步匹配 word 的下一个字符。", "Start DFS from every possible cell and match the next character of the word at each step."),
    text("当前路径上的格子要标记 visited，递归返回后撤销。", "Cells on the current path are marked visited and unmarked after recursion returns."),
    "O(rows * cols * 4^word length)",
    [
      {
        title: text("找到起点 A", "Find starting A"),
        description: text('样例 word="ABCCED"，从左上角 A 开始。', 'For word="ABCCED", start from the top-left A.'),
        operation: text("dfs(row,col, index=0)", "dfs(row,col, index=0)"),
        decision: text("当前格必须等于 word[index]。", "The current cell must equal word[index]."),
        delta: text("匹配 A。", "A is matched."),
        grid: [[{ value: "A", state: "active" }, { value: "B" }, { value: "C" }, { value: "E" }], [{ value: "S" }, { value: "F" }, { value: "C" }, { value: "S" }], [{ value: "A" }, { value: "D" }, { value: "E" }, { value: "E" }]],
      },
      {
        title: text("沿四邻域前进", "Move through four-neighbors"),
        description: text("从 A 向右匹配 B，再向右匹配 C。", "Move right from A to B, then right to C."),
        operation: text("for neighbor in four directions", "for neighbor in four directions"),
        decision: text("越界、已访问、字符不匹配都剪枝。", "Prune out-of-bounds, visited, or mismatched cells."),
        delta: text("路径 A->B->C。", "Path A->B->C."),
        grid: [[{ value: "A", state: "done" }, { value: "B", state: "done" }, { value: "C", state: "active" }, { value: "E" }], [{ value: "S" }, { value: "F" }, { value: "C" }, { value: "S" }], [{ value: "A" }, { value: "D" }, { value: "E" }, { value: "E" }]],
      },
      {
        title: text("回溯保证可尝试其他方向", "Backtrack to try other directions"),
        description: text("一条方向失败时撤销 visited，再尝试其他邻居。", "When one direction fails, unmark visited and try another neighbor."),
        operation: text("visited.remove(cell) after dfs", "visited.remove(cell) after dfs"),
        decision: text("同一个格子不能在同一条路径里重复使用。", "The same cell cannot be reused within one path."),
        delta: text("最终找到 ABCCED，返回 true。", "Eventually ABCCED is found, return true."),
        result: "true",
      },
    ],
    '[["A","B","C","E"],["S","F","C","S"],["A","D","E","E"]]\nABCCED',
  );
}

function longestConsecutiveCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "hashing",
    "hash",
    text("只从连续段起点计数", "Count Only from Sequence Starts"),
    text("先把所有数放进集合；只有 value-1 不存在时，value 才是一段连续序列的起点。", "Put all values into a set; value is a sequence start only when value-1 is absent."),
    text("每段只从起点向右扩展一次，避免每个数都重复数同一段。", "Each run expands only from its start, so the same run is not recounted from every value."),
    "O(n) time / O(n) space",
    [
      {
        title: text("建集合后找起点", "Build the set and find starts"),
        description: text("样例 [100,4,200,1,3,2] 中，1 是起点，因为 0 不在集合。", "In [100,4,200,1,3,2], 1 is a start because 0 is not in the set."),
        operation: text("if value - 1 not in set", "if value - 1 not in set"),
        decision: text("4 不是起点，因为 3 已经在集合里。", "4 is not a start because 3 is already in the set."),
        delta: text("只准备从 1、100、200 这类起点展开。", "Only values like 1, 100, and 200 will start expansions."),
        hashRows: [{ key: "1", value: "start", state: "active" }, { key: "2", value: "has predecessor" }, { key: "3", value: "has predecessor" }, { key: "4", value: "has predecessor" }],
      },
      {
        title: text("从 1 向右延伸", "Extend right from 1"),
        description: text("依次检查 2、3、4 都存在，所以长度变成 4。", "2, 3, and 4 all exist, so the run length becomes 4."),
        operation: text("while value + length in set: length++", "while value + length in set: length++"),
        decision: text("遇到 5 不存在，当前连续段结束。", "The run ends when 5 is absent."),
        delta: text("best = 4。", "best = 4."),
        array: cells([1, 2, 3, 4], [0, 1, 2, 3]),
        variables: [{ name: "length", value: "4", changed: true }, { name: "best", value: "4", changed: true }],
      },
      {
        title: text("跳过非起点", "Skip non-start values"),
        description: text("后续看到 2、3、4 时直接跳过，因为它们都有前驱。", "Later 2, 3, and 4 are skipped because each has a predecessor."),
        operation: text("continue when value - 1 exists", "continue when value - 1 exists"),
        decision: text("这样总工作量保持线性。", "This keeps the total work linear."),
        delta: text("答案是最长段长度 4。", "The answer is the longest run length, 4."),
        result: "4",
      },
    ],
    "[100,4,200,1,3,2]",
  );
}

function minimumWindowSubstringCurated(problem: VisualProblem): AlgorithmVisualization {
  const sourceChars = ["A", "D", "O", "B", "E", "C", "O", "D", "E", "B", "A", "N", "C"];
  return makeCurated(
    problem,
    "sliding-window",
    "window",
    text("覆盖计数窗口", "Coverage Counting Window"),
    text("need 记录还缺哪些字符；右端扩张直到全部覆盖，再左端收缩找最短。", "need tracks missing characters; expand right until covered, then shrink left to find the shortest window."),
    text("missing==0 表示当前窗口已经覆盖 t，但可能还能继续缩短。", "missing==0 means the current window covers t, but it may still be shrinkable."),
    "O(n + m) time / O(alphabet) space",
    [
      {
        title: text("记录目标需求", "Record target requirements"),
        description: text('s="ADOBECODEBANC", t="ABC"。需要 A、B、C 各 1 个。', 'For s="ADOBECODEBANC", t="ABC", need A, B, and C once.'),
        operation: text("need = Counter(t); missing = len(t)", "need = Counter(t); missing = len(t)"),
        decision: text("窗口外还缺 3 个字符。", "The empty window is missing 3 characters."),
        delta: text("missing=3。", "missing=3."),
        chars: cells(sourceChars, []),
        hashRows: [{ key: "A", value: "1", state: "active" }, { key: "B", value: "1" }, { key: "C", value: "1" }],
      },
      {
        title: text("扩张到第一次覆盖", "Expand until first coverage"),
        description: text("右端扫到 C 时，窗口 ADOBEC 覆盖了 A/B/C。", "When right reaches C, window ADOBEC covers A/B/C."),
        operation: text("if need[ch] > 0: missing--", "if need[ch] > 0: missing--"),
        decision: text("missing 变成 0，开始尝试收缩左端。", "missing becomes 0, so start shrinking left."),
        delta: text("best 暂时是 ADOBEC。", "The temporary best is ADOBEC."),
        chars: cells(sourceChars, [0, 3, 5]),
        window: { start: 0, end: 5 },
        variables: [{ name: "missing", value: "0", changed: true }],
      },
      {
        title: text("先记录窗口，再移走 A", "Record the window, then remove A"),
        description: text("ADOBEC 是第一个可行窗口。把左端 A 移走后，窗口不再覆盖 A，必须继续向右扩张。", "ADOBEC is the first valid window. After removing the left A, the window no longer covers A, so right must expand again."),
        operation: text("best=ADOBEC; left++", "best=ADOBEC; left++"),
        decision: text("移走必要字符 A 后 missing 回到 1。", "Removing the required A makes missing go back to 1."),
        delta: text("best=ADOBEC，left=1，missing=1。", "best=ADOBEC, left=1, missing=1."),
        chars: cells(sourceChars, [3, 5], [0]),
        window: { start: 1, end: 5 },
        variables: [{ name: "best", value: "ADOBEC" }, { name: "missing", value: "1", changed: true }],
      },
      {
        title: text("重新覆盖后继续收缩", "Recover coverage and shrink again"),
        description: text("右端扫到下一个 A 后再次覆盖。此时可以跳过 D/O/E 和多余的 B，窗口收缩到 CODEBA。", "When right reaches the next A, coverage is restored. D/O/E and the extra B can be skipped, shrinking the window to CODEBA."),
        operation: text("while missing==0 and left is redundant: left++", "while missing==0 and left is redundant: left++"),
        decision: text("只要移走左端后仍然覆盖 A/B/C，就继续收缩。", "As long as removing the left character still covers A/B/C, keep shrinking."),
        delta: text("left 推到 C，当前窗口 CODEBA。", "left advances to C, giving window CODEBA."),
        chars: cells(sourceChars, [5, 9, 10], [0, 1, 2, 3, 4]),
        window: { start: 5, end: 10 },
        variables: [{ name: "missing", value: "0" }, { name: "window", value: "CODEBA", changed: true }],
      },
      {
        title: text("最后一次收缩得到最短窗口", "Final shrink gives the shortest window"),
        description: text("右端到最后一个 C 后，旧的 C 变成多余字符，左端可以一路推进到 B。", "After right reaches the final C, the old C becomes redundant and left can advance to B."),
        operation: text("while missing == 0: update best; move left", "while missing == 0: update best; move left"),
        decision: text("移走必要字符后 missing 才会重新变大。", "missing grows again only when a required character is removed."),
        delta: text("最终答案是 BANC。", "Final answer is BANC."),
        chars: cells(sourceChars, [9, 10, 11, 12], [0, 1, 2, 3, 4, 5, 6, 7, 8]),
        window: { start: 9, end: 12 },
        variables: [{ name: "best", value: "BANC (9..12)", changed: true }],
        result: "BANC",
      },
    ],
    "ADOBECODEBANC\nABC",
  );
}

function setMatrixZeroesCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "graph-search",
    "grid",
    text("先记录零所在行列", "Record Zero Rows and Columns First"),
    text("先扫描出所有包含 0 的行和列，再统一生成结果，避免中途写 0 污染判断。", "First scan all rows and columns containing zeroes, then write the result so new zeroes do not pollute detection."),
    text("是否置零只由原矩阵的零位置决定。", "A cell is zeroed only because of zeroes in the original matrix."),
    "O(mn) time / O(m+n) space",
    [
      {
        title: text("发现原始 0", "Find original zeroes"),
        description: text("样例中心位置是 0，所以记录 row=1、col=1。", "The center cell is 0, so record row=1 and col=1."),
        operation: text("rows.add(row); cols.add(col)", "rows.add(row); cols.add(col)"),
        decision: text("这里只记录，不立即改矩阵。", "Only record now; do not mutate the matrix yet."),
        delta: text("rows={1}, cols={1}。", "rows={1}, cols={1}."),
        grid: [[{ value: "1" }, { value: "1" }, { value: "1" }], [{ value: "1" }, { value: "0", state: "active" }, { value: "1" }], [{ value: "1" }, { value: "1" }, { value: "1" }]],
      },
      {
        title: text("按记录生成结果", "Write result from records"),
        description: text("第 1 行和第 1 列全部变成 0，其他格保持原值。", "Row 1 and column 1 become zero; other cells keep their original values."),
        operation: text("0 if row in rows or col in cols else value", "0 if row in rows or col in cols else value"),
        decision: text("新写出来的 0 不会再引发额外置零。", "Newly written zeroes do not trigger extra zeroing."),
        delta: text("十字形被清零。", "The cross is zeroed."),
        grid: [[{ value: "1" }, { value: "0", state: "done" }, { value: "1" }], [{ value: "0", state: "done" }, { value: "0", state: "active" }, { value: "0", state: "done" }], [{ value: "1" }, { value: "0", state: "done" }, { value: "1" }]],
      },
      {
        title: text("返回新矩阵", "Return the new matrix"),
        description: text("seed 官方解法返回一个新矩阵；原地版本也遵循同一个行列标记思想。", "The seeded solution returns a new matrix; in-place versions use the same row/column marker idea."),
        operation: text("return result", "return result"),
        decision: text("关键是不让修改后的状态影响扫描阶段。", "The key is separating scanning from writing."),
        delta: text("结果确定。", "The result is fixed."),
        result: "[[1,0,1],[0,0,0],[1,0,1]]",
      },
    ],
    "[[1,1,1],[1,0,1],[1,1,1]]",
  );
}

function spiralMatrixCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "graph-search",
    "grid",
    text("四条边界螺旋收缩", "Four Boundaries Spiral Inward"),
    text("维护 top/bottom/left/right 四条边界，按上、右、下、左顺序读取。", "Maintain top/bottom/left/right boundaries and read top, right, bottom, then left."),
    text("每读完一条边，就把对应边界向内收一格。", "After reading one side, move that boundary inward by one."),
    "O(mn) time / O(1) extra space",
    [
      {
        title: text("先读最上边", "Read the top row first"),
        description: text("从 left 到 right 读取 1,2,3，然后 top 下移。", "Read 1,2,3 from left to right, then move top down."),
        operation: text("answer.extend(matrix[top][left:right+1]); top++", "answer.extend(matrix[top][left:right+1]); top++"),
        decision: text("上边界这一圈已经处理完。", "The top side of this ring is done."),
        delta: text("answer=[1,2,3]。", "answer=[1,2,3]."),
        grid: [[{ value: "1", state: "active" }, { value: "2", state: "active" }, { value: "3", state: "active" }], [{ value: "4" }, { value: "5" }, { value: "6" }], [{ value: "7" }, { value: "8" }, { value: "9" }]],
      },
      {
        title: text("再读右边和下边", "Read right side and bottom"),
        description: text("右边读 6,9；下边反向读 8,7。", "Read 6,9 on the right; read 8,7 backwards on the bottom."),
        operation: text("right--; bottom--", "right--; bottom--"),
        decision: text("每次读下边或左边前都要检查边界是否还有效。", "Check boundaries before reading bottom or left sides."),
        delta: text("外圈变成 [1,2,3,6,9,8,7]。", "The outer ring becomes [1,2,3,6,9,8,7]."),
        grid: [[{ value: "1", state: "done" }, { value: "2", state: "done" }, { value: "3", state: "done" }], [{ value: "4" }, { value: "5" }, { value: "6", state: "done" }], [{ value: "7", state: "done" }, { value: "8", state: "done" }, { value: "9", state: "done" }]],
      },
      {
        title: text("进入内圈", "Move to the inner ring"),
        description: text("左边读 4 后，剩下中心 5。", "After reading 4 on the left, only center 5 remains."),
        operation: text("left++; repeat while top<=bottom and left<=right", "left++; repeat while top<=bottom and left<=right"),
        decision: text("内圈按同样规则处理。", "The inner ring follows the same rules."),
        delta: text("最终结果 [1,2,3,6,9,8,7,4,5]。", "Final result [1,2,3,6,9,8,7,4,5]."),
        grid: [[{ value: "1", state: "done" }, { value: "2", state: "done" }, { value: "3", state: "done" }], [{ value: "4", state: "done" }, { value: "5", state: "active" }, { value: "6", state: "done" }], [{ value: "7", state: "done" }, { value: "8", state: "done" }, { value: "9", state: "done" }]],
        result: "[1,2,3,6,9,8,7,4,5]",
      },
    ],
    "[[1,2,3],[4,5,6],[7,8,9]]",
  );
}

function rotateImageCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "graph-search",
    "grid",
    text("倒序行后转置", "Reverse Rows then Transpose"),
    text("当前 seed 解法使用 `zip(*matrix[::-1])`：先把行上下翻转，再按列收集。", "The seeded solution uses `zip(*matrix[::-1])`: reverse rows vertically, then collect columns."),
    text("旋转后的每个位置来自原矩阵的对应列。", "Each rotated position comes from a corresponding original column."),
    "O(n^2) time / O(n^2) output space",
    [
      {
        title: text("先上下翻转行", "Reverse the row order"),
        description: text("[[1,2,3],[4,5,6],[7,8,9]] 先变成 [[7,8,9],[4,5,6],[1,2,3]]。", "[[1,2,3],[4,5,6],[7,8,9]] first becomes [[7,8,9],[4,5,6],[1,2,3]]."),
        operation: text("matrix[::-1]", "matrix[::-1]"),
        decision: text("这一步把原来的底行放到最上面。", "This puts the original bottom row on top."),
        delta: text("准备按列读取。", "Ready to read columns."),
        grid: [[{ value: "7", state: "active" }, { value: "8", state: "active" }, { value: "9", state: "active" }], [{ value: "4" }, { value: "5" }, { value: "6" }], [{ value: "1" }, { value: "2" }, { value: "3" }]],
      },
      {
        title: text("第一列成为第一行", "First column becomes first row"),
        description: text("翻转后第一列 7,4,1 就是旋转结果第一行。", "After reversal, the first column 7,4,1 is the first rotated row."),
        operation: text("zip(*reversed_rows)", "zip(*reversed_rows)"),
        decision: text("按列打包等价于转置。", "Collecting columns is a transpose."),
        delta: text("第一行 [7,4,1]。", "First row [7,4,1]."),
        grid: [[{ value: "7", state: "active" }, { value: "8" }, { value: "9" }], [{ value: "4", state: "active" }, { value: "5" }, { value: "6" }], [{ value: "1", state: "active" }, { value: "2" }, { value: "3" }]],
        result: "[7,4,1]",
      },
      {
        title: text("所有列完成旋转", "All columns produce the rotation"),
        description: text("继续读取列得到 [8,5,2] 和 [9,6,3]。", "Continue with columns to get [8,5,2] and [9,6,3]."),
        operation: text("[list(row) for row in zip(...)]", "[list(row) for row in zip(...)]"),
        decision: text("这不是 BFS 或零传播，而是矩阵坐标变换。", "This is a coordinate transform, not BFS or zero propagation."),
        delta: text("结果矩阵已生成。", "The result matrix is produced."),
        grid: [[{ value: "7", state: "done" }, { value: "4", state: "done" }, { value: "1", state: "done" }], [{ value: "8", state: "done" }, { value: "5", state: "done" }, { value: "2", state: "done" }], [{ value: "9", state: "done" }, { value: "6", state: "done" }, { value: "3", state: "done" }]],
        result: "[[7,4,1],[8,5,2],[9,6,3]]",
      },
    ],
    "[[1,2,3],[4,5,6],[7,8,9]]",
  );
}

function reverseLinkedListCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("prev/cur 逐条反转 next", "Reverse next Pointers with prev/cur"),
    text("每轮先保存 cur.next，再让 cur.next 指回 prev。", "Each round saves cur.next before pointing cur.next back to prev."),
    text("prev 始终是已经反转好的前缀头。", "prev is always the head of the reversed prefix."),
    "O(n) time / O(1) space",
    [
      {
        title: text("初始化两个指针", "Initialize two pointers"),
        description: text("prev=null，cur 指向 1。", "prev=null, cur points to 1."),
        operation: text("prev=None; cur=head", "prev=None; cur=head"),
        decision: text("空 prev 表示反转前缀还不存在。", "Empty prev means there is no reversed prefix yet."),
        delta: text("准备处理第一个节点。", "Ready to process the first node."),
        array: cells([1, 2, 3, 4], [0]),
        pointers: [{ index: 0, label: "cur" }],
      },
      {
        title: text("保存后继再改指针", "Save next before rewiring"),
        description: text("保存 nxt=2，然后把 1.next 指向 null。", "Save nxt=2, then point 1.next to null."),
        operation: text("nxt=cur.next; cur.next=prev", "nxt=cur.next; cur.next=prev"),
        decision: text("如果不先保存 nxt，就会丢失 2 后面的链。", "Without saving nxt first, the rest of the list would be lost."),
        delta: text("反转前缀变成 1。", "The reversed prefix is now 1."),
        array: cells([1, 2, 3, 4], [0, 1]),
        pointers: [{ index: 0, label: "prev" }, { index: 1, label: "cur" }],
      },
      {
        title: text("循环直到 cur 为空", "Repeat until cur is null"),
        description: text("每次推进 prev=cur、cur=nxt，最终 prev 指向 4。", "Advance prev=cur and cur=nxt; eventually prev points to 4."),
        operation: text("prev=cur; cur=nxt", "prev=cur; cur=nxt"),
        decision: text("cur 为空时，prev 就是新头。", "When cur is null, prev is the new head."),
        delta: text("结果 4->3->2->1。", "Result 4->3->2->1."),
        array: cells([4, 3, 2, 1], [], [0, 1, 2, 3]),
        result: "[4,3,2,1]",
      },
    ],
    "[1,2,3,4]",
  );
}

function palindromeLinkedListCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("收集值后双端比较", "Collect Values then Compare Ends"),
    text("当前 seed 解法先把链表值读进数组，再和反转数组比较。", "The seeded solution reads list values into an array, then compares it with its reverse."),
    text("判断回文比较的是值序列，不是节点引用。", "Palindrome checking compares the value sequence, not node references."),
    "O(n) time / O(n) space",
    [
      {
        title: text("读出链表值", "Read list values"),
        description: text("1->2->2->1 被读成数组 [1,2,2,1]。", "1->2->2->1 becomes [1,2,2,1]."),
        operation: text("values.append(node.val)", "values.append(node.val)"),
        decision: text("数组让两端比较更直观。", "The array makes two-end comparison direct."),
        delta: text("values=[1,2,2,1]。", "values=[1,2,2,1]."),
        array: cells([1, 2, 2, 1], [0, 3]),
      },
      {
        title: text("比较数组和反转数组", "Compare with the reversed array"),
        description: text("[1,2,2,1] 反转后仍然相同。", "[1,2,2,1] is unchanged after reversal."),
        operation: text("values == values[::-1]", "values == values[::-1]"),
        decision: text("两端值必须一一相等。", "Values at both ends must match pairwise."),
        delta: text("比较通过。", "The comparison succeeds."),
        array: cells(["1=1", "2=2"], [0, 1]),
      },
      {
        title: text("返回布尔结果", "Return the boolean result"),
        description: text("如果任意一对不相等，就返回 false。", "If any pair differs, return false."),
        operation: text("return values == reversed(values)", "return values == reversed(values)"),
        decision: text("这里没有修改链表结构。", "This version does not modify the list structure."),
        delta: text("结果 true。", "Result true."),
        result: "true",
      },
    ],
    "[1,2,2,1]",
  );
}

function mergeTwoListsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("dummy tail 逐个接小节点", "Dummy Tail Appends the Smaller Node"),
    text("tail 指向结果链尾；每次比较两条链当前节点，把较小者接到 tail 后面。", "tail points to the result tail; compare both current nodes and append the smaller one."),
    text("dummy 稳定结果头，最后返回 dummy.next。", "dummy stabilizes the result head; return dummy.next at the end."),
    "O(m+n) time / O(1) extra space",
    [
      {
        title: text("两条链从头比较", "Compare both heads"),
        description: text("list1=1->2->4，list2=1->3->4。先比较两个 1。", "list1=1->2->4, list2=1->3->4. First compare both 1s."),
        operation: text("if list1.val <= list2.val", "if list1.val <= list2.val"),
        decision: text("相等时先接 list1 的节点，保持规则稳定。", "On ties, append list1's node first for a stable rule."),
        delta: text("tail 接上 list1 的 1。", "tail appends list1's 1."),
        array: cells(["dummy", "1", "2", "4", "1", "3", "4"], [1, 4]),
      },
      {
        title: text("tail 推进", "Advance tail"),
        description: text("接上一个节点后，来源链和 tail 都向前移动。", "After appending a node, advance that source list and tail."),
        operation: text("tail.next = chosen; tail = tail.next", "tail.next = chosen; tail = tail.next"),
        decision: text("结果链始终保持有序。", "The result list stays sorted."),
        delta: text("结果前缀 1->1->2。", "Result prefix 1->1->2."),
        array: cells([1, 1, 2, 3, 4, 4], [2], [0, 1]),
      },
      {
        title: text("接上剩余后缀", "Attach the remaining suffix"),
        description: text("当一条链为空，另一条链剩余部分已经有序，直接接上。", "When one list is empty, the other remaining suffix is already sorted and can be attached."),
        operation: text("tail.next = list1 or list2", "tail.next = list1 or list2"),
        decision: text("不需要逐个复制剩余节点。", "No need to copy the remaining nodes one by one."),
        delta: text("结果 [1,1,2,3,4,4]。", "Result [1,1,2,3,4,4]."),
        result: "[1,1,2,3,4,4]",
      },
    ],
    "[1,2,4]\n[1,3,4]",
  );
}

function removeNthCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("快慢指针保持 n 格距离", "Fast/Slow Keep an n-node Gap"),
    text("fast 先走 n 步；随后 fast 和 slow 一起走，fast 到尾时 slow 在待删节点前面。", "fast first moves n steps; then both walk together, so slow stops before the node to delete."),
    text("dummy 让删除头节点也使用同一套逻辑。", "dummy lets head deletion use the same logic."),
    "O(n) time / O(1) space",
    [
      {
        title: text("fast 先走 n 步", "Move fast n steps first"),
        description: text("样例 [1,2,3,4,5], n=2。fast 从 dummy 出发先到 2。", "For [1,2,3,4,5], n=2. fast starts at dummy and reaches 2."),
        operation: text("for _ in range(n): fast = fast.next", "for _ in range(n): fast = fast.next"),
        decision: text("slow 还停在 dummy，二者相隔 2 个节点。", "slow stays at dummy, leaving a 2-node gap."),
        delta: text("gap=n。", "gap=n."),
        array: cells(["dummy", 1, 2, 3, 4, 5], [0, 2]),
        pointers: [{ index: 0, label: "slow" }, { index: 2, label: "fast" }],
      },
      {
        title: text("一起走到尾前", "Walk together until fast reaches the tail"),
        description: text("fast 到 5 时，slow 到 3，slow.next 正好是倒数第 2 个节点 4。", "When fast reaches 5, slow reaches 3, and slow.next is the 2nd node from the end: 4."),
        operation: text("while fast.next: fast=fast.next; slow=slow.next", "while fast.next: fast=fast.next; slow=slow.next"),
        decision: text("距离保持不变。", "The gap stays unchanged."),
        delta: text("待删除节点是 4。", "The node to delete is 4."),
        array: cells(["dummy", 1, 2, 3, 4, 5], [3, 5]),
        pointers: [{ index: 3, label: "slow" }, { index: 5, label: "fast" }],
      },
      {
        title: text("跳过 slow.next", "Skip slow.next"),
        description: text("让 3.next 指向 5，节点 4 被移除。", "Point 3.next to 5, removing node 4."),
        operation: text("slow.next = slow.next.next", "slow.next = slow.next.next"),
        decision: text("返回 dummy.next，而不是原 head。", "Return dummy.next, not the original head."),
        delta: text("结果 [1,2,3,5]。", "Result [1,2,3,5]."),
        array: cells([1, 2, 3, 5], [], [0, 1, 2, 3]),
        result: "[1,2,3,5]",
      },
    ],
    "[1,2,3,4,5]\n2",
  );
}

function swapPairsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("prev 后面两节点局部交换", "Swap the Two Nodes after prev"),
    text("每轮只交换 prev 后面的 first 和 second，然后 prev 移到这一对的尾部。", "Each round swaps first and second after prev, then moves prev to the tail of the swapped pair."),
    text("交换前保存 second.next，避免丢失后续链。", "Save second.next through rewiring so the suffix is not lost."),
    "O(n) time / O(1) space",
    [
      {
        title: text("定位一对节点", "Locate one pair"),
        description: text("prev=dummy，first=1，second=2。", "prev=dummy, first=1, second=2."),
        operation: text("first = prev.next; second = first.next", "first = prev.next; second = first.next"),
        decision: text("只有同时存在两个节点才交换。", "Swap only when two nodes exist."),
        delta: text("准备改三条 next。", "Prepare to rewrite three next pointers."),
        array: cells(["dummy", 1, 2, 3, 4], [0, 1, 2]),
      },
      {
        title: text("把 2 放到 1 前面", "Place 2 before 1"),
        description: text("first.next 指向 3，second.next 指向 1，prev.next 指向 2。", "first.next points to 3, second.next to 1, and prev.next to 2."),
        operation: text("first.next=second.next; second.next=first; prev.next=second", "first.next=second.next; second.next=first; prev.next=second"),
        decision: text("局部交换后后缀仍然连着。", "The suffix remains connected after the local swap."),
        delta: text("前缀变成 2->1。", "The prefix becomes 2->1."),
        array: cells([2, 1, 3, 4], [0, 1]),
      },
      {
        title: text("prev 移到交换后的尾部", "Move prev to the pair tail"),
        description: text("prev=1，再处理 3 和 4。", "prev=1, then process 3 and 4."),
        operation: text("prev = first", "prev = first"),
        decision: text("每轮固定处理后面两个节点。", "Each round handles the next two nodes."),
        delta: text("结果 [2,1,4,3]。", "Result [2,1,4,3]."),
        result: "[2,1,4,3]",
      },
    ],
    "[1,2,3,4]",
  );
}

function reverseKGroupCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "pointers",
    text("每 k 个节点成组反转", "Reverse Complete Groups of k"),
    text("先确认后面凑够 k 个节点；凑不够的尾部保持原顺序。", "First confirm that the next group has k nodes; an incomplete suffix stays unchanged."),
    text("每组内部反转后，把上一组尾部接到新组头。", "After reversing a group, connect the previous group tail to the new group head."),
    "O(n) time / O(1) space",
    [
      {
        title: text("找到本组第 k 个节点", "Find the kth node of the group"),
        description: text("样例 [1,2,3,4,5], k=2。第一组 kth=2。", "For [1,2,3,4,5], k=2. The first group has kth=2."),
        operation: text("advance kth k times from group_prev", "advance kth k times from group_prev"),
        decision: text("找不到 kth 就直接返回。", "If kth is not found, return immediately."),
        delta: text("group_next=3。", "group_next=3."),
        array: cells(["dummy", 1, 2, 3, 4, 5], [1, 2]),
      },
      {
        title: text("只反转这一组", "Reverse only this group"),
        description: text("cur 从 1 走到 group_next 之前，每个节点指向 prev。", "cur walks from 1 until group_next; every node points to prev."),
        operation: text("while cur is not group_next: cur.next = prev", "while cur is not group_next: cur.next = prev"),
        decision: text("prev 初始为 group_next，保证组尾接回后缀。", "prev starts as group_next, so the group tail reconnects to the suffix."),
        delta: text("第一组变成 2->1->3。", "The first group becomes 2->1->3."),
        array: cells([2, 1, 3, 4, 5], [0, 1], [2]),
      },
      {
        title: text("接回并处理下一组", "Reconnect and process the next group"),
        description: text("group_prev.next 指向 kth，group_prev 移到旧组头 1；下一组反转 3,4。", "group_prev.next points to kth, then group_prev moves to old head 1; next group reverses 3,4."),
        operation: text("group_prev.next = kth; group_prev = old_head", "group_prev.next = kth; group_prev = old_head"),
        decision: text("尾部 5 不足 k 个，保持不动。", "The trailing 5 has fewer than k nodes and stays unchanged."),
        delta: text("结果 [2,1,4,3,5]。", "Result [2,1,4,3,5]."),
        result: "[2,1,4,3,5]",
      },
    ],
    "[1,2,3,4,5]\n2",
  );
}

function sortListCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "linked-list-pointers",
    "scan",
    text("读值排序后重建链表", "Read Values, Sort, Rebuild"),
    text("当前 seed 解法把节点值收集到数组，排序后新建链表输出。", "The seeded solution collects node values into an array, sorts them, then builds a new list."),
    text("这不是指针原地归并；教学重点是值序列排序和重建。", "This is not in-place pointer merge sort; the teaching focus is sorting values and rebuilding."),
    "O(n log n) time / O(n) space",
    [
      {
        title: text("收集所有节点值", "Collect all values"),
        description: text("4->2->1->3 读成 values=[4,2,1,3]。", "4->2->1->3 becomes values=[4,2,1,3]."),
        operation: text("values.append(head.val)", "values.append(head.val)"),
        decision: text("后续排序在数组上完成。", "Sorting happens on the array."),
        delta: text("values 已完整。", "values is complete."),
        array: cells([4, 2, 1, 3], [0, 1, 2, 3]),
      },
      {
        title: text("排序值序列", "Sort the values"),
        description: text("sorted(values) 得到 [1,2,3,4]。", "sorted(values) gives [1,2,3,4]."),
        operation: text("for value in sorted(values)", "for value in sorted(values)"),
        decision: text("升序就是目标链表顺序。", "Ascending order is the target list order."),
        delta: text("准备重建节点。", "Ready to rebuild nodes."),
        array: cells([1, 2, 3, 4], [0, 1, 2, 3]),
      },
      {
        title: text("用 tail 重建链", "Rebuild with tail"),
        description: text("依次创建新节点并接到 tail 后面。", "Create new nodes and append them after tail."),
        operation: text("tail.next = ListNode(value); tail = tail.next", "tail.next = ListNode(value); tail = tail.next"),
        decision: text("返回 dummy.next。", "Return dummy.next."),
        delta: text("结果 [1,2,3,4]。", "Result [1,2,3,4]."),
        result: "[1,2,3,4]",
      },
    ],
    "[4,2,1,3]",
  );
}

function numberOfIslandsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "graph-search",
    "grid",
    text("遇到陆地就吃掉整座岛", "Flood-fill Each New Land Cell"),
    text("扫描网格；每遇到未访问的 1，就答案加一，并 DFS/BFS 标记整块连通陆地。", "Scan the grid; every unvisited 1 starts a new island count, then DFS/BFS marks the whole connected component."),
    text("四方向连通属于同一座岛，斜对角不算。", "Four-neighbor connectivity is one island; diagonals do not count."),
    "O(rows * cols) time",
    [
      {
        title: text("扫描到第一块陆地", "Scan to the first land cell"),
        description: text("左上角 1 未访问，说明发现新岛。", "The top-left 1 is unvisited, so a new island is found."),
        operation: text("if grid[r][c] == '1' and not seen", "if grid[r][c] == '1' and not seen"),
        decision: text("答案先加 1，再扩展这座岛。", "Increment the answer before expanding this island."),
        delta: text("count=1。", "count=1."),
        grid: [[{ value: "1", state: "active" }, { value: "1" }, { value: "0" }], [{ value: "1" }, { value: "0" }, { value: "0" }], [{ value: "0" }, { value: "0" }, { value: "1" }]],
      },
      {
        title: text("四方向扩展并标记", "Expand in four directions"),
        description: text("把相邻的 1 都标记为已访问，同一座岛不会重复计数。", "Mark neighboring 1s visited so the same island is not counted again."),
        operation: text("dfs(row+dr, col+dc)", "dfs(row+dr, col+dc)"),
        decision: text("越界、水域、已访问都停止。", "Stop on out-of-bounds, water, or visited cells."),
        delta: text("左上连通块处理完成。", "The top-left component is done."),
        grid: [[{ value: "1", state: "done" }, { value: "1", state: "done" }, { value: "0" }], [{ value: "1", state: "done" }, { value: "0" }, { value: "0" }], [{ value: "0" }, { value: "0" }, { value: "1" }]],
      },
      {
        title: text("继续扫描找下一座", "Continue scanning for the next island"),
        description: text("右下角 1 还未访问，因此是第二座岛。", "The bottom-right 1 is still unvisited, so it is the second island."),
        operation: text("repeat scan", "repeat scan"),
        decision: text("每个连通块只在第一次遇到时计数。", "Each component is counted only at its first cell."),
        delta: text("最终答案 2。", "Final answer 2."),
        grid: [[{ value: "1", state: "done" }, { value: "1", state: "done" }, { value: "0" }], [{ value: "1", state: "done" }, { value: "0" }, { value: "0" }], [{ value: "0" }, { value: "0" }, { value: "1", state: "active" }]],
        result: "2",
      },
    ],
    '[["1","1","0"],["1","0","0"],["0","0","1"]]',
  );
}

function inorderTraversalCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("左-根-右 DFS", "Left-Root-Right DFS"),
    text("中序遍历先完整处理左子树，再记录当前节点，最后处理右子树。", "Inorder traversal fully visits the left subtree, records the current node, then visits the right subtree."),
    text("answer 的追加时机固定在两次递归之间。", "answer is appended exactly between the two recursive calls."),
    "O(n) time / O(height) space",
    [
      {
        title: text("先走到最左侧", "Go to the leftmost node first"),
        description: text("树 [1,null,2,3] 中，从 1 没有左子树，记录 1 后进入右子树。", "In tree [1,null,2,3], 1 has no left subtree, so record 1 and enter its right subtree."),
        operation: text("dfs(node.left)", "dfs(node.left)"),
        decision: text("空节点直接返回。", "A null node returns immediately."),
        delta: text("answer=[1]。", "answer=[1]."),
        grid: [[{ value: "1", state: "active" }], [{ value: "-" }, { value: "2" }], [{ value: "3" }]],
      },
      {
        title: text("右子树仍按左-根-右", "Right subtree also uses left-root-right"),
        description: text("到节点 2 时先访问它的左孩子 3，再记录 2。", "At node 2, visit its left child 3 before recording 2."),
        operation: text("dfs(3); answer.append(2)", "dfs(3); answer.append(2)"),
        decision: text("递归规则不因左右层级改变。", "The recursive rule is unchanged at any level."),
        delta: text("answer=[1,3,2]。", "answer=[1,3,2]."),
        grid: [[{ value: "1", state: "done" }], [{ value: "-" }, { value: "2", state: "active" }], [{ value: "3", state: "done" }]],
      },
      {
        title: text("读出遍历序列", "Read the traversal sequence"),
        description: text("所有节点都在“左子树之后、右子树之前”被追加。", "Every node is appended after its left subtree and before its right subtree."),
        operation: text("return answer", "return answer"),
        decision: text("这不是层序，也不是前序。", "This is not level order or preorder."),
        delta: text("结果 [1,3,2]。", "Result [1,3,2]."),
        result: "[1,3,2]",
      },
    ],
    "[1,null,2,3]",
  );
}

function invertTreeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("递归交换左右子树", "Recursively Swap Left and Right"),
    text("每个节点把反转后的右子树放到左边，把反转后的左子树放到右边。", "Each node puts the inverted right subtree on the left and the inverted left subtree on the right."),
    text("交换动作发生在每个节点，空节点返回空。", "The swap happens at every node; null nodes return null."),
    "O(n) time / O(height) space",
    [
      {
        title: text("从根节点开始交换", "Start swapping at the root"),
        description: text("根 4 的左子树是 2，右子树是 7。", "Root 4 has left subtree 2 and right subtree 7."),
        operation: text("root.left, root.right = invert(right), invert(left)", "root.left, root.right = invert(right), invert(left)"),
        decision: text("左右子树要先递归反转。", "Both subtrees are recursively inverted."),
        delta: text("根的两侧将互换。", "The two sides of the root will swap."),
        grid: [[{ value: "4", state: "active" }], [{ value: "2" }, { value: "7" }]],
      },
      {
        title: text("子树内部也交换", "Swap inside subtrees too"),
        description: text("节点 7 的孩子 6 和 9 也会互换。", "Node 7's children 6 and 9 swap too."),
        operation: text("repeat for every node", "repeat for every node"),
        decision: text("不是只交换根节点。", "The root is not the only swapped node."),
        delta: text("右子树变成 7 的左 9、右 6。", "The right subtree becomes 7 with left 9 and right 6."),
        grid: [[{ value: "4" }], [{ value: "2" }, { value: "7", state: "active" }], [{ value: "1" }, { value: "3" }, { value: "6" }, { value: "9" }]],
      },
      {
        title: text("整棵树镜像完成", "Whole tree is mirrored"),
        description: text("最终层序是 [4,7,2,9,6,3,1]。", "The final level order is [4,7,2,9,6,3,1]."),
        operation: text("return root", "return root"),
        decision: text("每条左右边都反向。", "Every left/right edge is mirrored."),
        delta: text("返回反转后的根。", "Return the inverted root."),
        result: "[4,7,2,9,6,3,1]",
      },
    ],
    "[4,2,7,1,3,6,9]",
  );
}

function symmetricTreeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("成对镜像比较", "Compare Mirror Pairs"),
    text("同时比较左子树和右子树：外侧对外侧，内侧对内侧。", "Compare left and right subtrees together: outer with outer, inner with inner."),
    text("两个空节点才算匹配；只有一个空或值不同都会失败。", "Two null nodes match; one null or different values fail."),
    "O(n) time / O(height) space",
    [
      {
        title: text("从根的两个孩子开始", "Start from the root children"),
        description: text("比较左 2 和右 2，值相同。", "Compare left 2 with right 2; values match."),
        operation: text("mirror(root.left, root.right)", "mirror(root.left, root.right)"),
        decision: text("值相同还不够，子结构也要镜像。", "Equal values are not enough; child structure must mirror too."),
        delta: text("继续比较两组孩子。", "Continue with two child pairs."),
        grid: [[{ value: "1" }], [{ value: "2", state: "active" }, { value: "2", state: "active" }]],
      },
      {
        title: text("外侧和内侧分别比较", "Compare outer and inner pairs"),
        description: text("左.left 对右.right，左.right 对右.left。", "left.left pairs with right.right; left.right pairs with right.left."),
        operation: text("mirror(left.left, right.right) && mirror(left.right, right.left)", "mirror(left.left, right.right) && mirror(left.right, right.left)"),
        decision: text("方向不能写成同侧比较。", "Do not compare same-side children."),
        delta: text("3 对 3、4 对 4 都匹配。", "3 matches 3 and 4 matches 4."),
        grid: [[{ value: "1" }], [{ value: "2" }, { value: "2" }], [{ value: "3", state: "active" }, { value: "4", state: "active" }, { value: "4", state: "active" }, { value: "3", state: "active" }]],
      },
      {
        title: text("所有镜像对通过", "All mirror pairs pass"),
        description: text("递归没有发现不匹配，返回 true。", "No mismatch is found, so return true."),
        operation: text("return true", "return true"),
        decision: text("任一镜像对失败，整棵树就不对称。", "Any failed mirror pair makes the whole tree asymmetric."),
        delta: text("结果 true。", "Result true."),
        result: "true",
      },
    ],
    "[1,2,2,3,4,4,3]",
  );
}

function diameterTreeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("深度返回 + 直径更新", "Return Depth and Update Diameter"),
    text("DFS 返回节点高度；在每个节点用 leftDepth + rightDepth 更新经过该点的最长路径。", "DFS returns node depth; each node updates the best path through it with leftDepth + rightDepth."),
    text("返回给父节点的只能是一侧深度，直径可以同时用左右两侧。", "Only one side depth can be returned upward, while the diameter can use both sides."),
    "O(n) time / O(height) space",
    [
      {
        title: text("叶子深度为 1", "Leaves return depth 1"),
        description: text("节点 4 和 5 没有孩子，返回深度 1。", "Nodes 4 and 5 have no children and return depth 1."),
        operation: text("return 1 + max(left, right)", "return 1 + max(left, right)"),
        decision: text("空节点深度是 0。", "A null node has depth 0."),
        delta: text("left=1, right=1。", "left=1, right=1."),
        grid: [[{ value: "1" }], [{ value: "2" }, { value: "3" }], [{ value: "4", state: "active" }, { value: "5", state: "active" }]],
      },
      {
        title: text("节点 2 更新直径", "Node 2 updates the diameter"),
        description: text("经过 2 的路径 4-2-5 长度是 left+right=2 条边。", "The path 4-2-5 through node 2 has left+right=2 edges."),
        operation: text("best = max(best, left + right)", "best = max(best, left + right)"),
        decision: text("更新 best 后，向父节点只返回高度 2。", "After updating best, return only height 2 to the parent."),
        delta: text("best=2。", "best=2."),
        variables: [{ name: "best", value: "2", changed: true }, { name: "return depth", value: "2" }],
      },
      {
        title: text("根节点再汇总", "Root aggregates again"),
        description: text("根 1 左深度 2、右深度 1，直径候选是 3。", "Root 1 has left depth 2 and right depth 1, so the candidate diameter is 3."),
        operation: text("best=max(2, 2+1)", "best=max(2, 2+1)"),
        decision: text("答案是边数，不是节点数。", "The answer is edge count, not node count."),
        delta: text("最终直径 3。", "Final diameter 3."),
        result: "3",
      },
    ],
    "[1,2,3,4,5]",
  );
}

function levelOrderTreeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("队列按层弹出", "Queue Processes One Level at a Time"),
    text("每轮先记录当前队列长度，只弹出这一层的节点。", "Each round records the current queue length and pops exactly that level."),
    text("新入队的孩子属于下一层，不能混进当前层。", "Newly enqueued children belong to the next level, not the current one."),
    "O(n) time / O(width) space",
    [
      {
        title: text("根节点入队", "Queue the root"),
        description: text("第一层只有节点 3。", "The first level has only node 3."),
        operation: text("queue=[root]", "queue=[root]"),
        decision: text("队列长度 1 决定本轮只处理一个节点。", "Queue length 1 means this round processes one node."),
        delta: text("level=[3]。", "level=[3]."),
        queue: ["3"],
        grid: [[{ value: "3", state: "active" }], [{ value: "9" }, { value: "20" }]],
      },
      {
        title: text("孩子进入下一层", "Children enter the next level"),
        description: text("弹出 3 后，把 9 和 20 放进队列。", "After popping 3, enqueue 9 and 20."),
        operation: text("queue.append(left/right)", "queue.append(left/right)"),
        decision: text("它们会在下一轮一起组成第二层。", "They form the second level in the next round."),
        delta: text("answer=[[3]]，queue=[9,20]。", "answer=[[3]], queue=[9,20]."),
        queue: ["9", "20"],
      },
      {
        title: text("逐层收集答案", "Collect one array per level"),
        description: text("第二层是 [9,20]，第三层是 [15,7]。", "The second level is [9,20], and the third is [15,7]."),
        operation: text("answer.append(level)", "answer.append(level)"),
        decision: text("层之间的边界来自每轮开始时的队列长度。", "Level boundaries come from the queue length at the start of each round."),
        delta: text("结果 [[3],[9,20],[15,7]]。", "Result [[3],[9,20],[15,7]]."),
        result: "[[3],[9,20],[15,7]]",
      },
    ],
    "[3,9,20,null,null,15,7]",
  );
}

function sortedArrayBstCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("中点递归建平衡 BST", "Recursive Middle Builds a Balanced BST"),
    text("每段有序数组选中点做根，左半建左子树，右半建右子树。", "For each sorted segment, choose the middle as root, build the left half as the left subtree and the right half as the right subtree."),
    text("中点选择让左右规模尽量接近。", "Choosing the middle keeps both sides as close as possible."),
    "O(n) time / O(log n) recursion for balanced output",
    [
      {
        title: text("选择整段中点", "Choose the whole segment midpoint"),
        description: text("[-10,-3,0,5,9] 的中点是 0，作为根。", "The midpoint of [-10,-3,0,5,9] is 0, so it becomes root."),
        operation: text("mid = (left + right) // 2", "mid = (left + right) // 2"),
        decision: text("左边都小于 0，右边都大于 0。", "All left values are below 0 and all right values are above 0."),
        delta: text("root=0。", "root=0."),
        array: cells([-10, -3, 0, 5, 9], [2]),
      },
      {
        title: text("递归构造左右半段", "Recursively build both halves"),
        description: text("左半 [-10,-3] 选 -10 或 -3 取决于中点规则；seed 使用 lower middle。", "The left half [-10,-3] picks -10 or -3 depending on midpoint rule; the seed uses lower middle."),
        operation: text("build(left, mid-1); build(mid+1, right)", "build(left, mid-1); build(mid+1, right)"),
        decision: text("每个子问题仍然是有序数组建 BST。", "Every subproblem is still sorted-array-to-BST."),
        delta: text("左右子树规模平衡。", "Subtree sizes are balanced."),
        grid: [[{ value: "0", state: "active" }], [{ value: "-10" }, { value: "5" }]],
      },
      {
        title: text("空区间返回空节点", "Empty ranges return null"),
        description: text("递归边界 left > right 时停止。", "Stop when left > right."),
        operation: text("if left > right: return None", "if left > right: return None"),
        decision: text("所有值只被用一次。", "Each value is used exactly once."),
        delta: text("返回高度平衡 BST。", "Return a height-balanced BST."),
        result: "balanced BST",
      },
    ],
    "[-10,-3,0,5,9]",
  );
}

function kthSmallestBstCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("BST 中序第 k 个", "Inorder Finds the kth BST Value"),
    text("BST 的中序遍历天然升序；每弹出一个节点就让 k 减一。", "A BST's inorder traversal is sorted; decrement k when a node is popped/visited."),
    text("k 归零的当前节点就是答案。", "The current node when k reaches zero is the answer."),
    "O(h+k) time / O(h) space",
    [
      {
        title: text("一直压左链", "Push the left chain"),
        description: text("从 3 开始把 3、1 压栈，到最小值。", "Starting at 3, push 3 and 1 down to the smallest value."),
        operation: text("while cur: stack.append(cur); cur=cur.left", "while cur: stack.append(cur); cur=cur.left"),
        decision: text("栈顶总是下一个最小候选。", "The stack top is the next smallest candidate."),
        delta: text("stack=[3,1]。", "stack=[3,1]."),
        stack: [{ index: 0, value: "3" }, { index: 1, value: "1", state: "active" }],
      },
      {
        title: text("弹出一个就计数", "Pop one node and count it"),
        description: text("弹出 1，k 从 1 变成 0。", "Pop 1 and decrement k from 1 to 0."),
        operation: text("node=stack.pop(); k--", "node=stack.pop(); k--"),
        decision: text("中序弹出顺序就是升序。", "Inorder pop order is ascending."),
        delta: text("找到第 1 小：1。", "Found the 1st smallest: 1."),
        variables: [{ name: "k", value: "0", changed: true }],
        result: "1",
      },
      {
        title: text("若还没到 k 就转右子树", "Move to the right subtree if needed"),
        description: text("如果 k 还没归零，就令 cur=node.right 继续压左链。", "If k is not zero, set cur=node.right and keep pushing its left chain."),
        operation: text("cur = node.right", "cur = node.right"),
        decision: text("右子树里的值都比当前节点更大。", "Values in the right subtree are larger than the current node."),
        delta: text("本样例已经返回。", "This sample has already returned."),
        result: "1",
      },
    ],
    "[3,1,4,null,2]\n1",
  );
}

function rightSideViewCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("每层最后一个节点", "Last Node of Each Level"),
    text("先做层序遍历；每一层数组的最后一个值就是右视图。", "Run level order first; the last value of each level is the right-side view."),
    text("右视图不是只沿着 right 指针走。", "The right-side view is not simply following right pointers."),
    "O(n) time / O(width) space",
    [
      {
        title: text("按层收集节点", "Collect nodes level by level"),
        description: text("第一层 [1]，第二层 [2,3]。", "First level [1], second level [2,3]."),
        operation: text("levelOrder(root)", "levelOrder(root)"),
        decision: text("层序保证同层从左到右。", "Level order keeps each level left to right."),
        delta: text("levels 开始形成。", "levels starts forming."),
        queue: ["1", "2", "3"],
      },
      {
        title: text("读取每层末尾", "Read each level tail"),
        description: text("第二层末尾是 3，第三层末尾是 4。", "The second level tail is 3, and the third level tail is 4."),
        operation: text("view = [level[-1] for level in levels]", "view = [level[-1] for level in levels]"),
        decision: text("即使某层最右可见节点来自左子树，也能被 level[-1] 捕获。", "Even if the visible node comes from a left subtree, level[-1] captures it."),
        delta: text("view=[1,3,4]。", "view=[1,3,4]."),
        array: cells(["[1]", "[2,3]", "[5,4]"], [0, 1, 2]),
      },
      {
        title: text("返回右视图", "Return the right-side view"),
        description: text("只保留每层最后一个值。", "Keep only the last value from each level."),
        operation: text("return view", "return view"),
        decision: text("可视节点按从上到下输出。", "Visible nodes are returned top to bottom."),
        delta: text("结果 [1,3,4]。", "Result [1,3,4]."),
        result: "[1,3,4]",
      },
    ],
    "[1,2,3,null,5,null,4]",
  );
}

function buildTreeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("前序定根 + 中序切分", "Preorder Root and Inorder Split"),
    text("前序第一个值是当前根；在中序里找到根的位置，左边是左子树，右边是右子树。", "The first preorder value is the current root; its position in inorder splits the left and right subtrees."),
    text("左子树大小决定前序数组中左右子树的边界。", "The left subtree size determines the preorder boundaries for both subtrees."),
    "O(n) time / O(n) space",
    [
      {
        title: text("前序第一个值是根", "First preorder value is the root"),
        description: text("preorder=[3,9,20,15,7]，根是 3。", "preorder=[3,9,20,15,7], so root is 3."),
        operation: text("value = preorder[pre_left]", "value = preorder[pre_left]"),
        decision: text("前序顺序是根-左-右。", "Preorder order is root-left-right."),
        delta: text("root=3。", "root=3."),
        array: cells([3, 9, 20, 15, 7], [0]),
      },
      {
        title: text("在中序里切开左右子树", "Split left and right in inorder"),
        description: text("inorder=[9,3,15,20,7]，3 左边只有 9，右边是 15,20,7。", "inorder=[9,3,15,20,7]; 9 is left of 3, and 15,20,7 are right of 3."),
        operation: text("split = positions[value]", "split = positions[value]"),
        decision: text("left_size=1，所以前序里下一个 1 个值属于左子树。", "left_size=1, so the next 1 preorder value belongs to the left subtree."),
        delta: text("左子树 preorder=[9]，右子树 preorder=[20,15,7]。", "Left preorder=[9], right preorder=[20,15,7]."),
        array: cells([9, 3, 15, 20, 7], [1]),
      },
      {
        title: text("递归构造子树", "Recursively build subtrees"),
        description: text("右子树根是 20，再用中序切成 15 和 7。", "The right subtree root is 20, then inorder splits it into 15 and 7."),
        operation: text("build(pre ranges, inorder ranges)", "build(pre ranges, inorder ranges)"),
        decision: text("边界为空时返回 null。", "Return null for empty ranges."),
        delta: text("重建出原树。", "The original tree is reconstructed."),
        grid: [[{ value: "3", state: "done" }], [{ value: "9" }, { value: "20", state: "active" }], [{ value: "15" }, { value: "7" }]],
        result: "[3,9,20,null,null,15,7]",
      },
    ],
    "[3,9,20,15,7]\n[9,3,15,20,7]",
  );
}

function lcaTreeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("左右子树回传目标节点", "Left and Right Return Target Hits"),
    text("递归遇到 p 或 q 就返回该节点；如果左右子树都返回非空，当前节点就是最近公共祖先。", "Recursion returns the node when it sees p or q; if both left and right return non-null, the current node is the LCA."),
    text("单侧非空表示两个目标都在同一侧，向上继续回传。", "A single non-null side means the targets are in the same side, so return it upward."),
    "O(n) time / O(height) space",
    [
      {
        title: text("命中目标就回传", "Return immediately on a target"),
        description: text("遇到 p=5 或 q=1 时直接返回该节点。", "When p=5 or q=1 is found, return that node."),
        operation: text("if root is None or root is p or root is q: return root", "if root is None or root is p or root is q: return root"),
        decision: text("命中点不需要继续向下搜索。", "No need to search below a hit."),
        delta: text("左侧返回 5，右侧返回 1。", "Left returns 5, right returns 1."),
        grid: [[{ value: "3", state: "active" }], [{ value: "5", state: "done" }, { value: "1", state: "done" }]],
      },
      {
        title: text("左右都非空，当前就是答案", "Both sides non-null means current is answer"),
        description: text("根 3 的左子树找到 5，右子树找到 1。", "Root 3 finds 5 in the left subtree and 1 in the right subtree."),
        operation: text("if left and right: return root", "if left and right: return root"),
        decision: text("这是第一次把两个目标汇合的节点。", "This is the first node where both targets meet."),
        delta: text("LCA=3。", "LCA=3."),
        variables: [{ name: "left", value: "5" }, { name: "right", value: "1" }, { name: "return", value: "3", changed: true }],
      },
      {
        title: text("单侧命中则继续上交", "Single hit is passed upward"),
        description: text("如果 p 和 q 都在左侧，当前节点会返回 left 或 right 中非空的一边。", "If p and q are both on one side, the current node returns the non-null side."),
        operation: text("return left or right", "return left or right"),
        decision: text("只有左右分居时，当前节点才成为公共祖先。", "The current node becomes the LCA only when the targets are split across both sides."),
        delta: text("本样例返回 3。", "This sample returns 3."),
        result: "3",
      },
    ],
    "[3,5,1,6,2,0,8,null,null,7,4]\n5\n1",
  );
}

function permutationsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "backtracking",
    "backtracking",
    text("排序后枚举排列", "Sorted Permutation Enumeration"),
    text("当前 seed 解法直接枚举 sorted(nums) 的全排列并转成列表。", "The seeded solution enumerates all permutations of sorted(nums) and converts them to lists."),
    text("每个位置选择一个尚未使用的数，直到长度等于 n。", "Each position chooses an unused value until the path length reaches n."),
    "O(n! * n) time",
    [
      {
        title: text("先固定顺序来源", "Start from sorted input"),
        description: text("[1,2,3] 已经是枚举的基准顺序。", "[1,2,3] is the base order for enumeration."),
        operation: text("iter_permutations(sorted(nums))", "iter_permutations(sorted(nums))"),
        decision: text("排序让输出顺序稳定。", "Sorting keeps output order deterministic."),
        delta: text("准备填第 0 位。", "Ready to fill position 0."),
        array: cells([1, 2, 3], [0]),
      },
      {
        title: text("逐位选择未使用值", "Choose unused values by position"),
        description: text("例如先选 1，再从 2/3 中选下一位。", "For example choose 1 first, then choose the next value from 2/3."),
        operation: text("path.append(candidate)", "path.append(candidate)"),
        decision: text("同一个排列里每个元素只能用一次。", "Each element can be used once in a permutation."),
        delta: text("path=[1,2]。", "path=[1,2]."),
        stack: [{ index: 0, value: "1" }, { index: 1, value: "2", state: "active" }],
      },
      {
        title: text("满长度记录答案", "Record when full length is reached"),
        description: text("path=[1,2,3] 是一个完整排列，然后回退尝试 [1,3,2]。", "path=[1,2,3] is a complete permutation, then backtrack to try [1,3,2]."),
        operation: text("answer.append(path)", "answer.append(path)"),
        decision: text("回溯会系统遍历所有分支。", "Backtracking systematically explores all branches."),
        delta: text("最终共有 6 个排列。", "There are 6 permutations in total."),
        result: "6 permutations",
      },
    ],
    "[1,2,3]",
  );
}

function subsetsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "backtracking",
    "backtracking",
    text("每个数选或不选", "Include or Exclude Each Number"),
    text("DFS 在每个 index 做两条分支：跳过当前数，或把当前数放进 path。", "DFS creates two branches at each index: skip the current number or include it in path."),
    text("走到 index==n 时，当前 path 就是一个子集。", "When index==n, the current path is one subset."),
    "O(2^n * n) time",
    [
      {
        title: text("从 index=0 开始", "Start at index=0"),
        description: text("对于 [1,2,3]，先决定 1 要不要选。", "For [1,2,3], first decide whether to include 1."),
        operation: text("dfs(index + 1, path)", "dfs(index + 1, path)"),
        decision: text("第一条分支是不选 1。", "The first branch skips 1."),
        delta: text("path 仍为空。", "path remains empty."),
        array: cells([1, 2, 3], [0]),
      },
      {
        title: text("再走选择分支", "Then take the include branch"),
        description: text("把 1 加入 path，再进入 index=1。", "Append 1 to path, then move to index=1."),
        operation: text("path.append(nums[index]); dfs(index+1, path); path.pop()", "path.append(nums[index]); dfs(index+1, path); path.pop()"),
        decision: text("递归返回后必须 pop，避免影响兄弟分支。", "Pop after recursion so sibling branches are clean."),
        delta: text("path=[1]。", "path=[1]."),
        stack: [{ index: 0, value: "path=[1]", state: "active" }],
      },
      {
        title: text("叶子节点记录子集", "Record subsets at leaves"),
        description: text("每个数两种选择，所以 n=3 有 8 个子集。", "Each number has two choices, so n=3 gives 8 subsets."),
        operation: text("if index == len(nums): answer.append(path[:])", "if index == len(nums): answer.append(path[:])"),
        decision: text("空集也来自一路不选。", "The empty subset comes from skipping everything."),
        delta: text("输出排序后的所有子集。", "Return all sorted subsets."),
        result: "8 subsets",
      },
    ],
    "[1,2,3]",
  );
}

function phoneCombinationsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "backtracking",
    "backtracking",
    text("数字映射逐层拼接", "Digit Mapping Builds Prefixes"),
    text("每个数字对应一组字母；当前 seed 解法用列表推导把已有前缀和新字母做笛卡尔积。", "Each digit maps to letters; the seeded solution combines existing prefixes with new letters as a Cartesian product."),
    text("处理完一个数字后，answer 里的字符串长度都会加一。", "After one digit is processed, every string in answer grows by one."),
    "O(4^n * n) time",
    [
      {
        title: text("从空前缀开始", "Start from an empty prefix"),
        description: text('digits="23"，初始 answer=[""]。', 'For digits="23", start with answer=[""].'),
        operation: text("answer = ['']", "answer = ['']"),
        decision: text("没有数字时返回空列表；有数字时从空前缀扩展。", "No digits returns an empty list; otherwise expand from an empty prefix."),
        delta: text("准备处理数字 2。", "Ready to process digit 2."),
        variables: [{ name: "answer", value: "[\"\"]" }],
      },
      {
        title: text("数字 2 展开成 a/b/c", "Digit 2 expands to a/b/c"),
        description: text("空前缀分别拼上 a、b、c。", "Append a, b, and c to the empty prefix."),
        operation: text("prefix + char for char in mapping[digit]", "prefix + char for char in mapping[digit]"),
        decision: text("每个旧前缀都会复制出多个新前缀。", "Each old prefix creates multiple new prefixes."),
        delta: text("answer=[a,b,c]。", "answer=[a,b,c]."),
        array: cells(["a", "b", "c"], [0, 1, 2]),
      },
      {
        title: text("数字 3 继续拼接", "Digit 3 keeps appending"),
        description: text("a/b/c 分别拼 d/e/f，得到 ad、ae、af、bd...。", "a/b/c append d/e/f to get ad, ae, af, bd, ..."),
        operation: text("answer = [prefix + char ...]", "answer = [prefix + char ...]"),
        decision: text("最终长度是 3*3=9。", "The final count is 3*3=9."),
        delta: text("返回所有组合。", "Return all combinations."),
        result: "[ad,ae,af,bd,be,bf,cd,ce,cf]",
      },
    ],
    "23",
  );
}

function combinationSumCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "backtracking",
    "backtracking",
    text("剩余目标 + start 防重复", "Remaining Target with start Avoids Duplicates"),
    text("候选先去重排序；递归时从 start 开始枚举，允许重复使用当前 index。", "Candidates are deduplicated and sorted; recursion enumerates from start and may reuse the current index."),
    text("remain 变成 0 记录答案；候选大于 remain 时直接剪枝。", "Record an answer when remain reaches 0; break when a candidate exceeds remain."),
    "O(number of combinations * length)",
    [
      {
        title: text("排序并去重候选", "Sort and deduplicate candidates"),
        description: text("candidates=[2,3,6,7], target=7。", "candidates=[2,3,6,7], target=7."),
        operation: text("candidates = sorted(set(candidates))", "candidates = sorted(set(candidates))"),
        decision: text("固定顺序避免 [2,3,2] 和 [3,2,2] 重复。", "A fixed order avoids duplicates like [2,3,2] and [3,2,2]."),
        delta: text("start=0, remain=7。", "start=0, remain=7."),
        array: cells([2, 3, 6, 7], [0]),
      },
      {
        title: text("选择 2 后仍从 2 开始", "After choosing 2, start remains at 2"),
        description: text("允许重复使用同一个候选，所以 dfs(index, remain-value)。", "Reuse is allowed, so call dfs(index, remain-value)."),
        operation: text("dfs(index, remain - value, path)", "dfs(index, remain - value, path)"),
        decision: text("path=[2,2,3] 时 remain 归零。", "For path=[2,2,3], remain reaches zero."),
        delta: text("记录 [2,2,3]。", "Record [2,2,3]."),
        stack: [{ index: 0, value: "2" }, { index: 1, value: "2" }, { index: 2, value: "3", state: "active" }],
      },
      {
        title: text("大于剩余目标就剪枝", "Break when candidate exceeds remain"),
        description: text("如果 remain=1，后面的候选都更大，直接停止这一层。", "If remain=1, all later candidates are larger, so stop this level."),
        operation: text("if value > remain: break", "if value > remain: break"),
        decision: text("排序让这个剪枝成立。", "Sorting makes this pruning valid."),
        delta: text("最终答案 [[2,2,3],[7]]。", "Final answer [[2,2,3],[7]]."),
        result: "[[2,2,3],[7]]",
      },
    ],
    "[2,3,6,7]\n7",
  );
}

function palindromePartitionCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "backtracking",
    "backtracking",
    text("按回文前缀切分", "Split by Palindromic Prefixes"),
    text("从 start 开始枚举 end；只有 s[start:end+1] 是回文时才加入 path。", "Enumerate end from start; add s[start:end+1] only when it is a palindrome."),
    text("start 到达字符串末尾时，path 是一组完整切分。", "When start reaches the end, path is one complete partition."),
    "O(2^n * n) time",
    [
      {
        title: text("尝试第一个切片", "Try the first slice"),
        description: text('s="aab"，从 start=0 开始，"a" 是回文。', 'For s="aab", start=0 and "a" is a palindrome.'),
        operation: text("if is_palindrome(start, end)", "if is_palindrome(start, end)"),
        decision: text("只有回文片段可以进入下一层。", "Only palindromic pieces can enter the next level."),
        delta: text("path=[a]。", "path=[a]."),
        chars: cells(["a", "a", "b"], [0]),
      },
      {
        title: text("继续切剩余后缀", "Continue with the remaining suffix"),
        description: text("第二个 a 和 b 都是单字符回文，得到 [a,a,b]。", "The second a and b are single-character palindromes, giving [a,a,b]."),
        operation: text("dfs(end + 1, path)", "dfs(end + 1, path)"),
        decision: text("递归只处理还没切的后缀。", "Recursion only handles the unsplit suffix."),
        delta: text("记录 [a,a,b]。", "Record [a,a,b]."),
        stack: [{ index: 0, value: "a" }, { index: 1, value: "a" }, { index: 2, value: "b", state: "active" }],
      },
      {
        title: text("回退尝试更长回文", "Backtrack and try a longer palindrome"),
        description: text("从 start=0 还可以选择 aa，再接 b，得到 [aa,b]。", "From start=0, choose aa and then b, producing [aa,b]."),
        operation: text("path.pop(); try next end", "path.pop(); try next end"),
        decision: text("不是回文的片段如 aab 会被跳过。", "Non-palindromic pieces like aab are skipped."),
        delta: text("最终答案 [[a,a,b],[aa,b]]。", "Final answer [[a,a,b],[aa,b]]."),
        result: "[[\"a\",\"a\",\"b\"],[\"aa\",\"b\"]]",
      },
    ],
    "aab",
  );
}

function nQueensCurated(problem: VisualProblem): AlgorithmVisualization {
  const emptyBoard = (states: Record<string, VisualCell["state"]>, values: Record<string, string> = {}): VisualCell[][] => (
    Array.from({ length: 4 }, (_, row) => Array.from({ length: 4 }, (_, col) => ({
      value: values[`${row},${col}`] ?? ".",
      state: states[`${row},${col}`],
    })))
  );
  return makeCurated(
    problem,
    "backtracking",
    "backtracking",
    text("列与两条对角线剪枝", "Prune by Column and Two Diagonals"),
    text("按行放皇后；cols、row-col、row+col 三个集合判断当前位置是否冲突。", "Place one queen per row; cols, row-col, and row+col sets detect conflicts."),
    text("每行只放一个皇后，非法列直接跳过。", "Place exactly one queen per row and skip illegal columns."),
    "O(n!) time",
    [
      {
        title: text("第一行尝试一列", "Try a column in the first row"),
        description: text("n=4，先在 row=0 放一个 Q。", "For n=4, place one Q in row=0 first."),
        operation: text("cols.add(col); diag1.add(row-col); diag2.add(row+col)", "cols.add(col); diag1.add(row-col); diag2.add(row+col)"),
        decision: text("记录列和两条对角线，供后续行剪枝。", "Record the column and diagonals for pruning later rows."),
        delta: text("row 0 已放置。", "row 0 is placed."),
        grid: emptyBoard({ "0,0": "active", "1,0": "blocked", "1,1": "blocked", "1,2": "candidate", "1,3": "candidate" }, { "0,0": "Q", "1,0": "x", "1,1": "x" }),
      },
      {
        title: text("尝试 row 1 的安全列", "Try a safe column on row 1"),
        description: text("row=1 的 0、1 列冲突，只能先试 col=2 或 col=3。这里先放在 col=2。", "On row=1, columns 0 and 1 conflict, so only col=2 or col=3 can be tried. Try col=2 first."),
        operation: text("if col in cols or row-col in diag1 or row+col in diag2: continue", "if col in cols or row-col in diag1 or row+col in diag2: continue"),
        decision: text("安全列才进入下一层递归。", "Only safe columns enter the next recursive layer."),
        delta: text("放置 row 1 col 2。", "Place row 1 col 2."),
        grid: emptyBoard(
          { "0,0": "done", "1,0": "blocked", "1,1": "blocked", "1,2": "active", "1,3": "candidate", "2,0": "blocked", "2,1": "blocked", "2,2": "blocked", "2,3": "blocked" },
          { "0,0": "Q", "1,0": "x", "1,1": "x", "1,2": "Q", "2,0": "x", "2,1": "x", "2,2": "x", "2,3": "x" },
        ),
      },
      {
        title: text("遇到死路就回溯", "Backtrack at a dead end"),
        description: text("row=2 没有任何安全列，说明前面的 col=2 选择走不通，需要撤销它。", "row=2 has no safe column, so the earlier col=2 choice cannot work and must be undone."),
        operation: text("board[row][col]='.'; remove from sets", "board[row][col]='.'; remove from sets"),
        decision: text("回溯不是失败，而是换一个还没试过的分支。", "Backtracking is not a failure; it switches to an untried branch."),
        delta: text("撤销 row 1 col 2，改试 col 3。", "Undo row 1 col 2 and try col 3."),
        grid: emptyBoard(
          { "0,0": "done", "1,2": "blocked", "1,3": "active", "2,0": "blocked", "2,1": "candidate", "2,2": "blocked", "2,3": "blocked" },
          { "0,0": "Q", "1,2": "x", "1,3": "Q", "2,0": "x", "2,2": "x", "2,3": "x" },
        ),
      },
      {
        title: text("继续向下一行放置", "Continue to the next row"),
        description: text("选择 row=2 col=1 后，row=3 又没有安全列，所以这个分支也要回退。", "After choosing row=2 col=1, row=3 has no safe column, so this branch must also backtrack."),
        operation: text("dfs(row + 1)", "dfs(row + 1)"),
        decision: text("每层只关心当前行；后续无路时再返回上一层。", "Each layer handles one row; if later rows are blocked, control returns to the previous layer."),
        delta: text("第一行 col=0 的分支全部试完。", "All branches under first-row col=0 have been tried."),
        grid: emptyBoard(
          { "0,0": "done", "1,3": "done", "2,1": "active", "3,0": "blocked", "3,1": "blocked", "3,2": "blocked", "3,3": "blocked" },
          { "0,0": "Q", "1,3": "Q", "2,1": "Q", "3,0": "x", "3,1": "x", "3,2": "x", "3,3": "x" },
        ),
      },
      {
        title: text("换第一行位置后找到完整解", "Move the first queen and find a solution"),
        description: text("回到第一行，改放 col=1，可以得到 [1,3,0,2] 这一组安全列。", "Back at the first row, placing at col=1 leads to the safe columns [1,3,0,2]."),
        operation: text("row == n -> append board", "row == n -> append board"),
        decision: text("四行都放完且互不攻击，记录一个答案。", "All four rows are filled without attacks, so record one answer."),
        delta: text("记录第 1 个解。", "Record the first solution."),
        grid: emptyBoard(
          { "0,1": "match", "1,3": "match", "2,0": "match", "3,2": "match" },
          { "0,1": "Q", "1,3": "Q", "2,0": "Q", "3,2": "Q" },
        ),
        result: "[1,3,0,2]",
      },
      {
        title: text("继续回溯找其它解", "Keep backtracking for other solutions"),
        description: text("记录一个解后不会立刻停止；撤销最近一步继续搜索，最终还能得到 [2,0,3,1]。", "After recording one solution, search continues by undoing recent choices; eventually [2,0,3,1] is found too."),
        operation: text("backtrack after append", "backtrack after append"),
        decision: text("题目要求返回所有合法棋盘。", "The problem asks for all valid boards."),
        delta: text("n=4 一共有 2 个解。", "n=4 has 2 solutions."),
        grid: emptyBoard(
          { "0,2": "match", "1,0": "match", "2,3": "match", "3,1": "match" },
          { "0,2": "Q", "1,0": "Q", "2,3": "Q", "3,1": "Q" },
        ),
        result: "2 boards",
      },
    ],
    "4",
  );
}

function searchRangeCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "binary-search",
    "binary",
    text("两次 lower_bound 定左右边界", "Two lower_bounds Find Both Ends"),
    text("先找第一个 >= target 的位置，再找第一个 >= target+1 的位置减一。", "Find the first position >= target, then the first position >= target+1 minus one."),
    text("左边界不存在或值不等于 target，就返回 [-1,-1]。", "If the left boundary is absent or not equal to target, return [-1,-1]."),
    "O(log n) time / O(1) space",
    [
      {
        title: text("第一次找 target 的下界", "First lower_bound for target"),
        description: text("nums=[5,7,7,8,8,10], target=8，lower_bound(8)=3。", "For nums=[5,7,7,8,8,10], target=8, lower_bound(8)=3."),
        operation: text("start = lower_bound(target)", "start = lower_bound(target)"),
        decision: text("位置 3 是第一个不小于 8 的下标。", "Index 3 is the first index not less than 8."),
        delta: text("start=3。", "start=3."),
        array: cells([5, 7, 7, 8, 8, 10], [3]),
        pointers: [{ index: 3, label: "start" }],
      },
      {
        title: text("第二次找 target+1 的下界", "Second lower_bound for target+1"),
        description: text("lower_bound(9)=5，所以 8 的最后位置是 5-1=4。", "lower_bound(9)=5, so the last 8 is at 5-1=4."),
        operation: text("end = lower_bound(target + 1) - 1", "end = lower_bound(target + 1) - 1"),
        decision: text("这比向左右线性扩展更稳定。", "This is more stable than expanding linearly left and right."),
        delta: text("end=4。", "end=4."),
        array: cells([5, 7, 7, 8, 8, 10], [3, 4]),
      },
      {
        title: text("校验目标是否存在", "Validate that the target exists"),
        description: text("如果 start 越界或 nums[start] != target，就没有答案。", "If start is out of range or nums[start] != target, there is no answer."),
        operation: text("return [start, end]", "return [start, end]"),
        decision: text("本样例目标存在。", "The target exists in this sample."),
        delta: text("结果 [3,4]。", "Result [3,4]."),
        result: "[3,4]",
      },
    ],
    "[5,7,7,8,8,10]\n8",
  );
}

function pascalsTriangleCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("上一行相邻和生成下一行", "Adjacent Sums Build the Next Row"),
    text("每行两端都是 1，中间位置来自上一行左上和右上的和。", "Both ends of each row are 1; middle cells sum the two values above them."),
    text("第 row 行长度是 row+1。", "Row `row` has length row+1."),
    "O(numRows^2) time / O(numRows^2) output",
    [
      {
        title: text("先放全 1 行", "Start the row with ones"),
        description: text("row=2 时先创建 [1,1,1]。", "At row=2, create [1,1,1] first."),
        operation: text("current = [1] * (row + 1)", "current = [1] * (row + 1)"),
        decision: text("两端不需要计算。", "The two ends do not need computation."),
        delta: text("准备填中间 col=1。", "Ready to fill middle col=1."),
        dp: [[1], [1, 1], [1, null, 1]],
        activeCell: { row: 2, col: 1 },
      },
      {
        title: text("中间来自上一行相邻两项", "Middle comes from two adjacent values above"),
        description: text("current[1] = triangle[-1][0] + triangle[-1][1] = 2。", "current[1] = triangle[-1][0] + triangle[-1][1] = 2."),
        operation: text("current[col] = prev[col-1] + prev[col]", "current[col] = prev[col-1] + prev[col]"),
        decision: text("只填 1 <= col < row 的位置。", "Fill only positions where 1 <= col < row."),
        delta: text("第三行 [1,2,1]。", "Third row [1,2,1]."),
        dp: [[1], [1, 1], [1, 2, 1]],
        activeCell: { row: 2, col: 1 },
        dependencies: [{ row: 1, col: 0 }, { row: 1, col: 1 }],
      },
      {
        title: text("逐行追加到 triangle", "Append each row to triangle"),
        description: text("numRows=5 时最终生成 5 行。", "For numRows=5, generate 5 rows."),
        operation: text("triangle.append(current)", "triangle.append(current)"),
        decision: text("下一行只依赖最后一行。", "The next row depends only on the last row."),
        delta: text("结果包含 [1,4,6,4,1]。", "The result includes [1,4,6,4,1]."),
        result: "[[1],[1,1],[1,2,1],[1,3,3,1],[1,4,6,4,1]]",
      },
    ],
    "5",
  );
}

function uniquePathsCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "numeric",
    text("组合公式数路径", "Combinatorics Counts the Paths"),
    text("从左上到右下总共要走 m-1 次向下和 n-1 次向右；选择哪些步是向下即可。", "From top-left to bottom-right, take m-1 down moves and n-1 right moves; choose which moves are down."),
    text("当前 seed 解法使用 math.comb，而不是 DP 填表。", "The seeded solution uses math.comb, not a DP table."),
    "O(1) in Python big-int comb API",
    [
      {
        title: text("列出必须走的步数", "Count required moves"),
        description: text("m=3,n=7，需要向下 2 步，向右 6 步，共 8 步。", "For m=3,n=7, need 2 down moves and 6 right moves, 8 total."),
        operation: text("total = m + n - 2", "total = m + n - 2"),
        decision: text("任何合法路径都是这 8 步的排列。", "Every valid path is an ordering of these 8 moves."),
        delta: text("total=8。", "total=8."),
        variables: [{ name: "down", value: "2" }, { name: "right", value: "6" }],
      },
      {
        title: text("选择向下步的位置", "Choose positions of down moves"),
        description: text("从 8 个位置中选 2 个放 D，其他就是 R。", "Choose 2 of 8 positions for D; the rest are R."),
        operation: text("math.comb(m+n-2, m-1)", "math.comb(m+n-2, m-1)"),
        decision: text("选择向右步位置也等价。", "Choosing right-move positions is equivalent."),
        delta: text("C(8,2)=28。", "C(8,2)=28."),
        variables: [{ name: "C(8,2)", value: "28", changed: true }],
      },
      {
        title: text("返回路径数", "Return the path count"),
        description: text("没有障碍物，所以只需要组合计数。", "There are no obstacles, so combinatorics is enough."),
        operation: text("return comb(...)", "return comb(...)"),
        decision: text("这页不会展示格子 DP，因为当前解法不是那条路线。", "This page does not show grid DP because the current solution uses a formula."),
        delta: text("结果 28。", "Result 28."),
        result: "28",
      },
    ],
    "3\n7",
  );
}

function longestCommonSubsequenceCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("滚动一行 LCS", "One-row Rolling LCS"),
    text("dp[col] 表示处理到当前 text1 前缀时，与 text2 前 col 个字符的 LCS 长度。", "dp[col] is the LCS length between the current text1 prefix and the first col characters of text2."),
    text("prev 保存左上角旧值，避免一维数组更新时丢失依赖。", "prev stores the old top-left value so one-row updates keep the diagonal dependency."),
    "O(mn) time / O(n) space",
    [
      {
        title: text("初始化一行 0", "Initialize one row of zeroes"),
        description: text('text1="abcde", text2="ace"，空前缀 LCS 都是 0。', 'For text1="abcde", text2="ace", empty-prefix LCS values are 0.'),
        operation: text("dp = [0] * (len(text2)+1)", "dp = [0] * (len(text2)+1)"),
        decision: text("多出来的第 0 列代表空串。", "The extra column 0 represents the empty string."),
        delta: text("dp=[0,0,0,0]。", "dp=[0,0,0,0]."),
        dp: [[0, 0, 0, 0]],
        dpCols: ["", "a", "c", "e"],
      },
      {
        title: text("字符相等用左上角 +1", "Matching chars use diagonal + 1"),
        description: text("处理 a 对 a 时，dp[1]=prev+1=1。", "When processing a against a, dp[1]=prev+1=1."),
        operation: text("if char1 == char2: dp[col] = prev + 1", "if char1 == char2: dp[col] = prev + 1"),
        decision: text("prev 是更新前的 dp[col-1]。", "prev is dp[col-1] before the update."),
        delta: text("dp=[0,1,1,1]。", "dp=[0,1,1,1]."),
        dp: [[0, 1, 1, 1]],
        dpCols: ["", "a", "c", "e"],
        activeCell: { row: 0, col: 1 },
        dependencies: [{ row: 0, col: 0 }],
      },
      {
        title: text("字符不同取上方或左方最大", "Different chars take max of up and left"),
        description: text("不匹配时，保留旧 dp[col] 或 dp[col-1] 中较大者。", "On mismatch, keep max of old dp[col] and dp[col-1]."),
        operation: text("dp[col] = max(dp[col], dp[col-1])", "dp[col] = max(dp[col], dp[col-1])"),
        decision: text("最终 dp[-1] 是答案。", "Final dp[-1] is the answer."),
        delta: text("abcde 与 ace 的 LCS 长度是 3。", "LCS length of abcde and ace is 3."),
        dp: [[0, 1, 2, 3]],
        dpCols: ["", "a", "c", "e"],
        activeCell: { row: 0, col: 3 },
        dependencies: [{ row: 0, col: 2 }],
        result: "3",
      },
    ],
    "abcde\nace",
  );
}

function editDistanceCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "dynamic-programming",
    "dp",
    text("滚动一行编辑距离", "One-row Edit Distance"),
    text("dp[col] 表示当前 word1 前缀变成 word2 前 col 个字符的最小操作数。", "dp[col] is the minimum edits from the current word1 prefix to the first col characters of word2."),
    text("插入、删除、替换分别来自左、上、左上三个状态。", "Insert, delete, and replace come from left, up, and diagonal states."),
    "O(mn) time / O(n) space",
    [
      {
        title: text("空串边界初始化", "Initialize empty-string boundary"),
        description: text('word2="ros" 时，空串变成 r/ro/ros 需要 1/2/3 次插入。', 'For word2="ros", empty string to r/ro/ros needs 1/2/3 insertions.'),
        operation: text("dp = list(range(len(word2)+1))", "dp = list(range(len(word2)+1))"),
        decision: text("第 0 行是后续转移基础。", "Row 0 is the base for later transitions."),
        delta: text("dp=[0,1,2,3]。", "dp=[0,1,2,3]."),
        dp: [[0, 1, 2, 3]],
        dpCols: ["", "r", "o", "s"],
      },
      {
        title: text("每行先设置删除成本", "Set deletion cost at row start"),
        description: text("处理 word1 第 row 个字符时，dp[0]=row。", "When processing row characters of word1, dp[0]=row."),
        operation: text("prev = dp[0]; dp[0] = row", "prev = dp[0]; dp[0] = row"),
        decision: text("把非空前缀变成空串只能删除。", "A non-empty prefix becomes empty only by deletion."),
        delta: text("第 1 行起点为 1。", "Row 1 starts with 1."),
        dp: [[1, 1, 2, 3]],
        dpCols: ["", "r", "o", "s"],
        activeCell: { row: 0, col: 0 },
        variables: [{ name: "dp[0]", value: "1", changed: true }, { name: "prev", value: "0" }],
      },
      {
        title: text("匹配沿用左上，不匹配取三者最小 +1", "Match uses diagonal, mismatch takes min+1"),
        description: text("horse -> ros 最终需要 3 次操作。", "horse -> ros ultimately needs 3 edits."),
        operation: text("1 + min(replace, delete, insert)", "1 + min(replace, delete, insert)"),
        decision: text("saved/prev 用来保存一维滚动时的左上角。", "saved/prev preserves the diagonal value during one-row updates."),
        delta: text("答案 dp[-1]=3。", "Answer dp[-1]=3."),
        dp: [[5, 4, 4, 3]],
        dpCols: ["", "r", "o", "s"],
        activeCell: { row: 0, col: 3 },
        dependencies: [{ row: 0, col: 2 }],
        result: "3",
      },
    ],
    "horse\nros",
  );
}

function kmeansOneIterationCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "ai-basics",
    "numeric",
    text("固定中心的一次分配", "One Assignment Pass with Fixed Centroids"),
    text("只执行 KMeans 的 assignment step：每个点选择最近中心，中心本身不更新。", "Run only the KMeans assignment step: each point chooses its nearest centroid, and centroids are not updated."),
    text("比较平方距离即可，因为开方不会改变远近顺序。", "Squared distances are enough because square roots do not change ranking."),
    "O(points * centroids * dimensions)",
    [
      {
        title: text("中心点保持不变", "Centroids stay fixed"),
        description: text("centroids=[[0,0],[10,10]]，本题不做重新求中心。", "centroids=[[0,0],[10,10]], and this problem does not recompute centroids."),
        operation: text("for point in points", "for point in points"),
        decision: text("每个样本独立选择最近中心。", "Each sample independently chooses the nearest centroid."),
        delta: text("准备计算点到各中心的距离。", "Ready to compute distances to every centroid."),
        array: cells(["C0(0,0)", "C1(10,10)"], [0, 1]),
      },
      {
        title: text("比较平方距离", "Compare squared distances"),
        description: text("点 [8,8] 到 C0 的距离平方是 128，到 C1 是 8，所以分到 C1。", "Point [8,8] has squared distance 128 to C0 and 8 to C1, so it goes to C1."),
        operation: text("sum((point[d] - centroid[d]) ** 2)", "sum((point[d] - centroid[d]) ** 2)"),
        decision: text("取距离最小的中心编号。", "Choose the index of the nearest centroid."),
        delta: text("P2 -> 1。", "P2 -> 1."),
        hashRows: [{ key: "P2->C0", value: "128" }, { key: "P2->C1", value: "8", state: "match" }],
      },
      {
        title: text("输出每个点的簇编号", "Return one cluster id per point"),
        description: text("[0,0] 和 [1,1] 更靠近 C0，[8,8] 更靠近 C1。", "[0,0] and [1,1] are closer to C0; [8,8] is closer to C1."),
        operation: text("assignments.append(best_index)", "assignments.append(best_index)"),
        decision: text("没有第二轮迭代。", "There is no second iteration."),
        delta: text("结果 [0,0,1]。", "Result [0,0,1]."),
        result: "[0,0,1]",
      },
    ],
    "[[0,0],[1,1],[8,8]]\n[[0,0],[10,10]]",
  );
}

function softmaxCrossEntropyCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "ai-basics",
    "numeric",
    text("稳定 Softmax 后取负对数", "Stable Softmax then Negative Log"),
    text("先减去最大 logit，计算 softmax，再返回目标类别概率的负对数。", "Subtract the maximum logit, compute softmax, then return the negative log probability of the target class."),
    text("整体平移 logits 不改变 softmax 概率，但能避免 exp 溢出。", "Shifting all logits does not change softmax probabilities, but prevents exp overflow."),
    "O(classes) time / O(classes) space",
    [
      {
        title: text("减去最大值", "Subtract the maximum"),
        description: text("logits=[2.0,1.0,0.1]，最大值是 2.0，平移后是 [0,-1,-1.9]。", "For logits=[2.0,1.0,0.1], max is 2.0 and shifted values are [0,-1,-1.9]."),
        operation: text("offset = max(logits)", "offset = max(logits)"),
        decision: text("最大项的 exp 变成 exp(0)=1。", "The largest term becomes exp(0)=1."),
        delta: text("避免大指数。", "Avoid large exponentials."),
        array: cells(["0", "-1", "-1.9"], [0]),
      },
      {
        title: text("求归一化分母", "Compute the normalization denominator"),
        description: text("分母是 exp(0)+exp(-1)+exp(-1.9)。", "The denominator is exp(0)+exp(-1)+exp(-1.9)."),
        operation: text("total = sum(exp(value - offset))", "total = sum(exp(value - offset))"),
        decision: text("目标类别是下标 0。", "The target class is index 0."),
        delta: text("p[target] 约为 0.659。", "p[target] is about 0.659."),
        variables: [{ name: "target", value: "0" }, { name: "p0", value: "0.659", changed: true }],
      },
      {
        title: text("取目标概率的负对数", "Take negative log of target probability"),
        description: text("交叉熵 = -log(p[target])。", "Cross entropy = -log(p[target])."),
        operation: text("-((logits[target] - offset) - log(total))", "-((logits[target] - offset) - log(total))"),
        decision: text("输出按题目要求保留 4 位。", "Output is rounded to 4 decimals by the problem contract."),
        delta: text("结果 0.4170。", "Result 0.4170."),
        result: "0.4170",
      },
    ],
    "[2.0,1.0,0.1]\n0",
  );
}

function subarraySumCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "prefix-sum",
    "hash",
    text("前缀和次数找补数", "Prefix Sum Counts Find Complements"),
    text("当前前缀为 prefix 时，所有历史 prefix-k 都能和当前位置组成一个和为 k 的子数组。", "At current prefix, every historical prefix-k forms a subarray ending here with sum k."),
    text("先查 counts[prefix-k]，再把当前 prefix 写回，避免空区间。", "Query counts[prefix-k] before storing current prefix to avoid empty ranges."),
    "O(n) time / O(n) space",
    [
      {
        title: text("空前缀计数为 1", "Count the empty prefix once"),
        description: text("nums=[1,1,1], k=2。空前缀让从下标 0 开始的区间可被统计。", "For nums=[1,1,1], k=2. The empty prefix counts ranges starting at index 0."),
        operation: text("counts = {0: 1}", "counts = {0: 1}"),
        decision: text("没有这个 0，子数组 [1,1] 会漏掉。", "Without this 0, subarray [1,1] would be missed."),
        delta: text("prefix=0, answer=0。", "prefix=0, answer=0."),
        hashRows: [{ key: "0", value: "1", state: "active" }],
      },
      {
        title: text("读到第二个 1 时命中补数", "Second 1 hits the complement"),
        description: text("prefix=2，需要找 prefix-k=0，历史里有 1 次。", "prefix=2, need prefix-k=0, which appeared once before."),
        operation: text("answer += counts[prefix - k]", "answer += counts[prefix - k]"),
        decision: text("这对应子数组 nums[0..1]。", "This corresponds to subarray nums[0..1]."),
        delta: text("answer=1。", "answer=1."),
        array: cells([1, 1, 1], [1], [0]),
        hashRows: [{ key: "0", value: "1", state: "match" }, { key: "1", value: "1" }],
      },
      {
        title: text("查询后写回当前前缀", "Store current prefix after querying"),
        description: text("继续到第三个 1 时 prefix=3，查 1 再得到一个区间。", "At the third 1, prefix=3 and querying 1 gives one more range."),
        operation: text("counts[prefix] += 1", "counts[prefix] += 1"),
        decision: text("写回顺序保证区间非空。", "The write-back order keeps ranges non-empty."),
        delta: text("最终答案 2。", "Final answer 2."),
        result: "2",
      },
    ],
    "[1,1,1]\n2",
  );
}

function maxDepthCurated(problem: VisualProblem): AlgorithmVisualization {
  return makeCurated(
    problem,
    "tree-traversal",
    "tree",
    text("左右高度取最大再加一", "One plus the Deeper Child"),
    text("空节点深度为 0；非空节点深度是 1 + max(左子树深度, 右子树深度)。", "A null node has depth 0; a non-null node has depth 1 + max(left depth, right depth)."),
    text("每个节点只向父节点返回一个高度值。", "Each node returns exactly one height value to its parent."),
    "O(n) time / O(height) space",
    [
      {
        title: text("叶子节点返回 1", "Leaf nodes return 1"),
        description: text("节点 15 和 7 没有孩子，所以深度都是 1。", "Nodes 15 and 7 have no children, so each returns depth 1."),
        operation: text("if not root: return 0", "if not root: return 0"),
        decision: text("叶子的左右空子树都是 0。", "A leaf's two null children both return 0."),
        delta: text("depth(15)=1, depth(7)=1。", "depth(15)=1, depth(7)=1."),
        grid: [[{ value: "3" }], [{ value: "9" }, { value: "20" }], [{ value: "15", state: "active" }, { value: "7", state: "active" }]],
      },
      {
        title: text("节点 20 汇总左右高度", "Node 20 aggregates child depths"),
        description: text("20 的左右高度都是 1，所以它返回 2。", "Node 20 has child depths 1 and 1, so it returns 2."),
        operation: text("1 + max(left, right)", "1 + max(left, right)"),
        decision: text("这里只取更深的一侧，不把左右相加。", "Take the deeper side; do not add both sides."),
        delta: text("depth(20)=2。", "depth(20)=2."),
        variables: [{ name: "left", value: "1" }, { name: "right", value: "1" }, { name: "return", value: "2", changed: true }],
      },
      {
        title: text("根节点得到全树深度", "Root gets the whole-tree depth"),
        description: text("根 3 左深度 1，右深度 2，所以答案是 3。", "Root 3 has left depth 1 and right depth 2, so the answer is 3."),
        operation: text("return 1 + max(1, 2)", "return 1 + max(1, 2)"),
        decision: text("最大深度是最长根到叶路径的节点数。", "Maximum depth is the number of nodes on the longest root-to-leaf path."),
        delta: text("结果 3。", "Result 3."),
        result: "3",
      },
    ],
    "[3,9,20,null,null,15,7]",
  );
}

function curatedVisualization(problem: VisualProblem): AlgorithmVisualization | null {
  if (problem.slug === "logistic-regression-sigmoid") return logisticSigmoidCurated(problem);
  if (problem.slug === "knn-majority-vote") return knnVoteCurated(problem);
  if (problem.slug === "kmeans-one-iteration") return kmeansOneIterationCurated(problem);
  if (problem.slug === "scaled-dot-product-attention") return scaledAttentionCurated(problem);
  if (problem.slug === "softmax-cross-entropy") return softmaxCrossEntropyCurated(problem);
  if (problem.slug === "attention-mask-apply") return attentionMaskCurated(problem);
  if (problem.slug === "longest-consecutive-sequence") return longestConsecutiveCurated(problem);
  if (problem.slug === "minimum-window-substring") return minimumWindowSubstringCurated(problem);
  if (problem.slug === "subarray-sum-equals-k") return subarraySumCurated(problem);
  if (problem.slug === "single-number") return singleNumberCurated(problem);
  if (problem.slug === "add-two-numbers") return addTwoNumbersCurated(problem);
  if (problem.slug === "valid-parentheses") return validParenthesesCurated(problem);
  if (problem.slug === "maximum-subarray") return maximumSubarrayCurated(problem);
  if (problem.slug === "climbing-stairs") return climbingStairsCurated(problem);
  if (problem.slug === "container-with-most-water") return containerWaterCurated(problem);
  if (problem.slug === "find-the-duplicate-number") return findDuplicateCurated(problem);
  if (problem.slug === "trapping-rain-water") return trappingRainWaterCurated(problem);
  if (problem.slug === "sliding-window-maximum") return slidingWindowMaximumCurated(problem);
  if (problem.slug === "rotate-array") return rotateArrayCurated(problem);
  if (problem.slug === "product-of-array-except-self") return productExceptSelfCurated(problem);
  if (problem.slug === "first-missing-positive") return firstMissingPositiveCurated(problem);
  if (problem.slug === "set-matrix-zeroes") return setMatrixZeroesCurated(problem);
  if (problem.slug === "spiral-matrix") return spiralMatrixCurated(problem);
  if (problem.slug === "rotate-image") return rotateImageCurated(problem);
  if (problem.slug === "find-all-anagrams-in-a-string") return findAllAnagramsCurated(problem);
  if (problem.slug === "search-a-2d-matrix") return searchMatrixFlatCurated(problem);
  if (problem.slug === "search-a-2d-matrix-ii") return matrixStaircaseSearchCurated(problem);
  if (problem.slug === "search-in-rotated-sorted-array") return rotatedSearchCurated(problem);
  if (problem.slug === "find-minimum-in-rotated-sorted-array") return rotatedMinimumCurated(problem);
  if (problem.slug === "median-of-two-sorted-arrays") return medianSortedArraysCurated(problem);
  if (problem.slug === "next-permutation") return nextPermutationCurated(problem);
  if (problem.slug === "reverse-linked-list") return reverseLinkedListCurated(problem);
  if (problem.slug === "palindrome-linked-list") return palindromeLinkedListCurated(problem);
  if (problem.slug === "linked-list-cycle") return linkedListCycleCurated(problem);
  if (problem.slug === "linked-list-cycle-ii") return linkedListCycleEntryCurated(problem);
  if (problem.slug === "merge-two-sorted-lists") return mergeTwoListsCurated(problem);
  if (problem.slug === "remove-nth-node-from-end-of-list") return removeNthCurated(problem);
  if (problem.slug === "swap-nodes-in-pairs") return swapPairsCurated(problem);
  if (problem.slug === "reverse-nodes-in-k-group") return reverseKGroupCurated(problem);
  if (problem.slug === "intersection-of-two-linked-lists") return intersectionLinkedListsCurated(problem);
  if (problem.slug === "copy-list-with-random-pointer") return copyRandomListCurated(problem);
  if (problem.slug === "sort-list") return sortListCurated(problem);
  if (problem.slug === "group-anagrams") return groupAnagramsCurated(problem);
  if (problem.slug === "merge-intervals") return mergeIntervalsCurated(problem);
  if (problem.slug === "merge-k-sorted-lists") return mergeKSortedListsCurated(problem);
  if (problem.slug === "lru-cache") return lruCacheCurated(problem);
  if (problem.slug === "min-stack") return minStackCurated(problem);
  if (problem.slug === "largest-rectangle-in-histogram") return largestRectangleCurated(problem);
  if (problem.slug === "find-median-from-data-stream") return medianFinderCurated(problem);
  if (problem.slug === "alien-dictionary") return alienDictionaryCurated(problem);
  if (problem.slug === "two-car-parking-lot") return twoCarParkingLotCurated(problem);
  if (problem.slug === "best-time-to-buy-and-sell-stock") return bestTimeStockCurated(problem);
  if (problem.slug === "jump-game") return jumpGameCurated(problem);
  if (problem.slug === "jump-game-ii") return jumpGameIiCurated(problem);
  if (problem.slug === "house-robber") return houseRobberCurated(problem);
  if (problem.slug === "perfect-squares") return perfectSquaresCurated(problem);
  if (problem.slug === "coin-change") return coinChangeCurated(problem);
  if (problem.slug === "word-break") return wordBreakCurated(problem);
  if (problem.slug === "partition-equal-subset-sum") return partitionEqualSubsetCurated(problem);
  if (problem.slug === "longest-valid-parentheses") return longestValidParenthesesCurated(problem);
  if (problem.slug === "decode-string") return decodeStringCurated(problem);
  if (problem.slug === "partition-labels") return partitionLabelsCurated(problem);
  if (problem.slug === "number-of-islands") return numberOfIslandsCurated(problem);
  if (problem.slug === "course-schedule") return courseScheduleCurated(problem);
  if (problem.slug === "implement-trie-prefix-tree") return trieCurated(problem);
  if (problem.slug === "binary-tree-inorder-traversal") return inorderTraversalCurated(problem);
  if (problem.slug === "maximum-depth-of-binary-tree") return maxDepthCurated(problem);
  if (problem.slug === "invert-binary-tree") return invertTreeCurated(problem);
  if (problem.slug === "symmetric-tree") return symmetricTreeCurated(problem);
  if (problem.slug === "diameter-of-binary-tree") return diameterTreeCurated(problem);
  if (problem.slug === "binary-tree-level-order-traversal") return levelOrderTreeCurated(problem);
  if (problem.slug === "convert-sorted-array-to-binary-search-tree") return sortedArrayBstCurated(problem);
  if (problem.slug === "path-sum-iii") return pathSumCurated(problem);
  if (problem.slug === "flatten-binary-tree-to-linked-list") return flattenTreeCurated(problem);
  if (problem.slug === "validate-binary-search-tree") return validateBstCurated(problem);
  if (problem.slug === "kth-smallest-element-in-a-bst") return kthSmallestBstCurated(problem);
  if (problem.slug === "binary-tree-right-side-view") return rightSideViewCurated(problem);
  if (problem.slug === "construct-binary-tree-from-preorder-and-inorder-traversal") return buildTreeCurated(problem);
  if (problem.slug === "lowest-common-ancestor-of-a-binary-tree") return lcaTreeCurated(problem);
  if (problem.slug === "binary-tree-maximum-path-sum") return treeMaxPathCurated(problem);
  if (problem.slug === "permutations") return permutationsCurated(problem);
  if (problem.slug === "subsets") return subsetsCurated(problem);
  if (problem.slug === "letter-combinations-of-a-phone-number") return phoneCombinationsCurated(problem);
  if (problem.slug === "combination-sum") return combinationSumCurated(problem);
  if (problem.slug === "generate-parentheses") return generateParenthesesCurated(problem);
  if (problem.slug === "word-search") return wordSearchCurated(problem);
  if (problem.slug === "palindrome-partitioning") return palindromePartitionCurated(problem);
  if (problem.slug === "n-queens") return nQueensCurated(problem);
  if (problem.slug === "find-first-and-last-position-of-element-in-sorted-array") return searchRangeCurated(problem);
  if (problem.slug === "pascals-triangle") return pascalsTriangleCurated(problem);
  if (problem.slug === "unique-paths") return uniquePathsCurated(problem);
  if (problem.slug === "longest-palindromic-substring") return longestPalindromeCurated(problem);
  if (problem.slug === "longest-common-subsequence") return longestCommonSubsequenceCurated(problem);
  if (problem.slug === "edit-distance") return editDistanceCurated(problem);
  if (problem.slug === "longest-increasing-subsequence") return longestIncreasingSubsequenceCurated(problem);
  if (problem.slug === "maximum-product-subarray") return maximumProductSubarrayCurated(problem);
  if (problem.slug === "majority-element") return majorityElementCurated(problem);
  if (problem.slug.includes("threshold") || hasAnyTag(problem, ["DSU", "Union Find", "Offline"])) return offlineDsuCurated(problem);
  if (problem.slug === "top-k-frequent-elements") return topKFrequentCurated(problem);
  if (problem.slug === "kth-largest-element-in-an-array") return heapTopKCurated(problem);
  if (problem.slug.includes("kth-largest")) return heapTopKCurated(problem);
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
