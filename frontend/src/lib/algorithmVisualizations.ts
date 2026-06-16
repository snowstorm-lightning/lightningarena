import type { ProblemDetail, ProblemListItem } from "./schemas";
import type { Locale } from "./i18n";

type LocalizedString = Partial<Record<Locale, string>> & { zh: string };
type VisualProblem = Pick<ProblemDetail | ProblemListItem, "slug" | "tags"> & {
  title?: string;
  sample_testcases?: Array<{ input: string; output: string }>;
  visualization?: Record<string, unknown> | null;
};

export type AlgorithmVisualKind =
  | "hash"
  | "pointers"
  | "window"
  | "binary"
  | "grid"
  | "dp"
  | "stack"
  | "tree"
  | "graph"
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

export type AlgorithmVisualStep = {
  title: LocalizedString;
  description: LocalizedString;
  array?: VisualCell[];
  chars?: VisualCell[];
  pointers?: VisualPointer[];
  window?: { start: number; end: number };
  hashRows?: Array<{ key: string; value: string; state?: "active" | "match" | "muted" }>;
  grid?: VisualCell[][];
  dp?: Array<Array<number | null>>;
  activeCell?: { row: number; col: number };
  stack?: Array<{ index: number; value: string; state?: "active" | "done" }>;
  queue?: string[];
  result?: string;
};

export type AlgorithmVisualization = {
  slug: string;
  topicId: string;
  kind: AlgorithmVisualKind;
  templateName?: LocalizedString;
  title: LocalizedString;
  subtitle: LocalizedString;
  input: string;
  invariant: LocalizedString;
  complexity: string;
  steps: AlgorithmVisualStep[];
};

const VISUAL_KINDS = new Set<AlgorithmVisualKind>([
  "hash",
  "pointers",
  "window",
  "binary",
  "grid",
  "dp",
  "stack",
  "tree",
  "graph",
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

function externalVisualization(problem: VisualProblem): AlgorithmVisualization | null {
  const spec = problem.visualization;
  if (!spec || typeof spec !== "object") return null;
  const rawSteps = Array.isArray(spec.steps) ? spec.steps : [];
  if (rawSteps.length < 2) return null;
  const steps: AlgorithmVisualStep[] = rawSteps.slice(0, 8).map((item, index) => {
    const record = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const state = record.state && typeof record.state === "object" ? record.state as Record<string, unknown> : {};
    const visualStep: AlgorithmVisualStep = {
      title: localized(record.title, `Step ${index + 1}`),
      description: localized(record.description, ""),
    };
    visualStep.array = stateCells(state.array);
    visualStep.chars = stateCells(state.chars);
    visualStep.pointers = statePointers(state.pointers);
    visualStep.hashRows = stateHashRows(state.hashRows ?? state.table ?? state.map);
    visualStep.grid = stateGrid(state.grid);
    visualStep.dp = Array.isArray(state.dp) ? state.dp as Array<Array<number | null>> : undefined;
    visualStep.stack = stateStack(state.stack);
    visualStep.queue = Array.isArray(state.queue) ? state.queue.map(String) : undefined;
    visualStep.result = typeof state.result === "string" ? state.result : undefined;
    if (!visualStep.array && !visualStep.chars && !visualStep.hashRows && !visualStep.grid && !visualStep.dp && !visualStep.stack && !visualStep.queue && !visualStep.result) {
      visualStep.result = typeof record.description === "string" ? record.description : undefined;
    }
    return visualStep;
  });
  return {
    slug: problem.slug,
    topicId: "agent-visualization",
    kind: safeKind(spec.kind),
    templateName: text("题解生成", "Solution-generated"),
    title: localized(spec.title, `${problemTitle(problem)} visualization`),
    subtitle: localized(spec.subtitle, "Step through the official solution."),
    input: typeof spec.input === "string" && spec.input.trim() ? spec.input.trim() : sampleInput(problem, ""),
    invariant: localized(spec.invariant, "Track the state defined by the official solution."),
    complexity: typeof spec.complexity === "string" && spec.complexity.trim() ? spec.complexity.trim() : "see official solution",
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
    text("把状态建成节点和边，再明确 BFS/DFS 的访问顺序。", "Model states as nodes and edges, then choose BFS or DFS visitation order."),
    text("visited 通常在入队/入栈时标记，避免同一状态重复进入前沿。", "visited is usually marked on enqueue/push to avoid duplicate frontier entries."),
    "usually O(V + E) time",
    [
      {
        title: text("建立前沿", "Create the frontier"),
        description: text("把起点、所有源点或初始状态放入队列/栈。", "Put starts, all sources, or initial states into the queue/stack."),
        grid: [[{ value: "1", state: "active" }, { value: "1" }, { value: "0" }], [{ value: "0" }, { value: "1" }, { value: "1" }]],
        queue: ["(0,0)"],
      },
      {
        title: text("访问邻居", "Visit neighbors"),
        description: text("弹出一个状态，枚举四邻域、边表或下一步可达状态。", "Pop one state and enumerate grid neighbors, adjacency edges, or reachable next states."),
        grid: [[{ value: "1", state: "done" }, { value: "1", state: "active" }, { value: "0" }], [{ value: "0" }, { value: "1" }, { value: "1" }]],
        queue: ["(0,1)", "(1,1)"],
      },
      {
        title: text("完成连通块/层数", "Finish component or level"),
        description: text("BFS 可统计层数，DFS 可吃掉一个连通块，拓展题可在状态里放更多变量。", "BFS can count levels, DFS can consume a component, and state-space problems can carry extra variables."),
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
    "graph",
    text("拓扑排序入度", "Topological Sort by Indegree"),
    text("有向边表达依赖关系，入度为 0 的节点最先处理。", "Directed edges encode dependencies; zero-indegree nodes are processed first."),
    text("每处理一个节点，就释放它指向的后继；处理数量不足说明有环。", "Processing a node releases its successors; too few processed nodes means a cycle."),
    "O(V + E) time / O(V + E) space",
    [
      {
        title: text("从约束建边", "Build edges from constraints"),
        description: text("课程依赖或字母先后关系都要先统一成 u -> v。", "Course prerequisites or letter order constraints must become u -> v edges."),
        hashRows: [{ key: "w -> e", value: "edge", state: "active" }, { key: "e -> r", value: "edge" }],
      },
      {
        title: text("入度为 0 入队", "Queue zero indegree nodes"),
        description: text("只有没有前置依赖的节点可以进入当前批次。", "Only nodes with no remaining prerequisites can enter the current batch."),
        hashRows: [{ key: "w", value: "0", state: "match" }, { key: "e", value: "1" }, { key: "r", value: "1" }],
        queue: ["w"],
      },
      {
        title: text("释放后继", "Release successors"),
        description: text("弹出 w 后，e 的入度减 1；如果变成 0，就加入队列。", "After popping w, decrement e; if it becomes zero, enqueue it."),
        hashRows: [{ key: "e", value: "0", state: "match" }, { key: "r", value: "1" }],
        queue: ["e"],
        result: "order grows",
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
    "scan",
    text("位运算状态压缩", "Bitwise State Compression"),
    text("用二进制位保存奇偶、集合或局部状态。", "Use bits to store parity, sets, or compact state."),
    text("同一个位模式重复出现时，可以通过异或、与或移位快速合并。", "Repeated bit patterns can be merged quickly with xor, and, or, and shifts."),
    "O(n) time / O(1) or compact space",
    [
      {
        title: text("把值看成位模式", "Read values as bit patterns"),
        description: text("例如 x ^ x = 0，x ^ 0 = x，所以成对元素会抵消。", "For example, x ^ x = 0 and x ^ 0 = x, so paired elements cancel out."),
        array: cells([4, 1, 2, 1, 2], [0]),
        result: "xor = 100",
      },
      {
        title: text("逐步合并", "Combine step by step"),
        description: text("扫描过程中状态只保留必要的位信息，不保留完整历史。", "During scanning, the state keeps only necessary bit information, not full history."),
        array: cells([4, 1, 2, 1, 2], [3], [0, 1, 2]),
        result: "xor = 110",
      },
      {
        title: text("状态即答案", "State is the answer"),
        description: text("最终位状态直接对应剩余数字、集合或可行性。", "The final bit state directly maps to the remaining number, set, or feasibility."),
        array: cells([4, 1, 2, 1, 2], [], [0, 1, 2, 3, 4]),
        result: "answer = 4",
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
  return externalVisualization(problem) ?? DEMO_FACTORIES[problem.slug]?.() ?? templateVisualization(problem);
}
