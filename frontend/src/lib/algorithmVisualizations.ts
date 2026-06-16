import type { ProblemDetail, ProblemListItem } from "./schemas";
import type { Locale } from "./i18n";

type LocalizedString = Partial<Record<Locale, string>> & { zh: string };
type VisualProblem = Pick<ProblemDetail | ProblemListItem, "slug" | "tags">;

export type AlgorithmVisualKind = "hash" | "pointers" | "window" | "binary" | "grid" | "dp" | "stack";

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
  title: LocalizedString;
  subtitle: LocalizedString;
  input: string;
  invariant: LocalizedString;
  complexity: string;
  steps: AlgorithmVisualStep[];
};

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

export const VISUALIZATION_SLUGS = Object.freeze(Object.keys(DEMO_FACTORIES));

export function hasAlgorithmVisualization(problem?: VisualProblem | null): boolean {
  return Boolean(problem && DEMO_FACTORIES[problem.slug]);
}

export function getAlgorithmVisualization(problem?: VisualProblem | null): AlgorithmVisualization | null {
  if (!problem) return null;
  return DEMO_FACTORIES[problem.slug]?.() ?? null;
}
