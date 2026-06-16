import type { ProblemDetail, ProblemListItem } from "./schemas";
import type { Locale } from "./i18n";
import { hasAlgorithmVisualization } from "./algorithmVisualizations";

export type LocalizedString = Partial<Record<Locale, string>> & { zh: string };
export type LearningTopicLevel = "foundation" | "core" | "advanced";
export type LearningRelationKind = "prerequisite" | "advance" | "combine" | "contrast";

export type LearningTopic = {
  id: string;
  label: LocalizedString;
  summary: LocalizedString;
  pattern: LocalizedString;
  level: LearningTopicLevel;
  tags: string[];
  prerequisiteIds: string[];
  problemSlugs: string[];
  visualSlugs: string[];
  pitfalls: LocalizedString[];
  position: { x: number; y: number };
};

export type LearningRelation = {
  id: string;
  source: string;
  target: string;
  kind: LearningRelationKind;
  label: LocalizedString;
};

type TopicProblem = Pick<ProblemDetail | ProblemListItem, "slug" | "tags">;

export const LEARNING_TOPICS: LearningTopic[] = [
  {
    id: "arrays",
    label: { zh: "数组与扫描", en: "Arrays & Scans" },
    summary: { zh: "先建立顺序数据、下标和一次扫描的直觉。", en: "Build intuition for indexed data and linear scans." },
    pattern: { zh: "明确每个下标代表的状态，尽量在一次遍历中维护答案。", en: "Define what each index means and maintain the answer during one pass." },
    level: "foundation",
    tags: ["Array"],
    prerequisiteIds: [],
    problemSlugs: ["two-sum", "move-zeroes", "rotate-array", "product-of-array-except-self"],
    visualSlugs: ["two-sum", "move-zeroes"],
    pitfalls: [
      { zh: "不要急着嵌套循环；先问是否能用一个状态边扫边更新。", en: "Avoid jumping to nested loops; first ask which state can be updated while scanning." },
    ],
    position: { x: 0, y: 140 },
  },
  {
    id: "hashing",
    label: { zh: "哈希记忆", en: "Hash Memory" },
    summary: { zh: "用集合或映射把“见过什么”变成 O(1) 查询。", en: "Use sets or maps to query prior observations in O(1)." },
    pattern: { zh: "把配对、去重、计数、前缀状态都转成键值查询。", en: "Turn pairing, deduping, counting, and prefix states into key-value lookups." },
    level: "foundation",
    tags: ["Hash Table"],
    prerequisiteIds: ["arrays"],
    problemSlugs: ["two-sum", "group-anagrams", "longest-consecutive-sequence", "subarray-sum-equals-k"],
    visualSlugs: ["two-sum"],
    pitfalls: [
      { zh: "先查再写还是先写再查，决定了同一个元素会不会被重复使用。", en: "Check-before-write versus write-before-check decides whether the same element can be reused." },
    ],
    position: { x: 260, y: 20 },
  },
  {
    id: "two-pointers",
    label: { zh: "双指针", en: "Two Pointers" },
    summary: { zh: "用两个位置表达边界、候选区间或快慢速度。", en: "Represent boundaries, candidate ranges, or different speeds with two positions." },
    pattern: { zh: "让每次移动都排除一批不可能答案，或保持一段有意义的区间。", en: "Every move should discard impossible answers or preserve a meaningful interval." },
    level: "core",
    tags: ["Two Pointers"],
    prerequisiteIds: ["arrays"],
    problemSlugs: ["move-zeroes", "3sum", "container-with-most-water", "sort-colors", "find-the-duplicate-number"],
    visualSlugs: ["move-zeroes", "3sum", "sort-colors"],
    pitfalls: [
      { zh: "指针移动条件要来自不变量，而不是凭感觉左右试。", en: "Pointer moves should follow invariants rather than trial-and-error." },
    ],
    position: { x: 260, y: 230 },
  },
  {
    id: "sliding-window",
    label: { zh: "滑动窗口", en: "Sliding Window" },
    summary: { zh: "把双指针变成可扩张、可收缩的连续区间。", en: "Turn two pointers into an expandable and shrinkable contiguous range." },
    pattern: { zh: "右端负责纳入新元素，左端负责恢复约束，答案在满足约束时更新。", en: "The right side admits new items, the left side restores constraints, and answers update when valid." },
    level: "core",
    tags: ["Sliding Window"],
    prerequisiteIds: ["hashing", "two-pointers"],
    problemSlugs: ["longest-substring-without-repeating-characters", "find-all-anagrams-in-a-string", "minimum-window-substring", "sliding-window-maximum"],
    visualSlugs: ["longest-substring-without-repeating-characters"],
    pitfalls: [
      { zh: "固定窗口和可变窗口的收缩时机不同，先判断窗口类型。", en: "Fixed and variable windows shrink at different moments; identify the window type first." },
    ],
    position: { x: 560, y: 130 },
  },
  {
    id: "prefix-sum",
    label: { zh: "前缀状态", en: "Prefix State" },
    summary: { zh: "把区间问题改写成两个前缀状态的差。", en: "Rewrite range questions as differences between prefix states." },
    pattern: { zh: "扫描时保存历史前缀，当前前缀只需要寻找一个互补状态。", en: "Store historical prefixes; the current prefix only needs its complementary state." },
    level: "core",
    tags: ["Prefix Sum"],
    prerequisiteIds: ["arrays", "hashing"],
    problemSlugs: ["subarray-sum-equals-k", "path-sum-iii", "product-of-array-except-self"],
    visualSlugs: [],
    pitfalls: [
      { zh: "初始化空前缀很关键，否则从下标 0 开始的区间会漏掉。", en: "Initialize the empty prefix, or ranges starting at index 0 will be missed." },
    ],
    position: { x: 560, y: -60 },
  },
  {
    id: "binary-search",
    label: { zh: "二分边界", en: "Binary Boundaries" },
    summary: { zh: "在有序空间或单调答案上稳定缩小范围。", en: "Shrink a sorted space or monotonic answer range reliably." },
    pattern: { zh: "先定义搜索区间含义，再用 mid 判断保留哪一侧。", en: "Define the search interval first, then use mid to decide which side remains." },
    level: "core",
    tags: ["Binary Search"],
    prerequisiteIds: ["arrays"],
    problemSlugs: ["search-insert-position", "search-a-2d-matrix", "find-first-and-last-position-of-element-in-sorted-array", "find-minimum-in-rotated-sorted-array"],
    visualSlugs: ["search-insert-position"],
    pitfalls: [
      { zh: "不要混用闭区间和半开区间；循环条件必须和区间定义一致。", en: "Do not mix closed and half-open intervals; the loop condition must match the interval definition." },
    ],
    position: { x: 560, y: 350 },
  },
  {
    id: "linked-list-pointers",
    label: { zh: "链表指针", en: "Linked List Pointers" },
    summary: { zh: "把数组下标思维迁移到节点引用、dummy 和快慢指针。", en: "Transfer index thinking to node references, dummy heads, and fast-slow pointers." },
    pattern: { zh: "先画清楚要改哪条 next，再决定 prev/current/fast/slow 的职责。", en: "Draw which next pointer changes before assigning prev/current/fast/slow roles." },
    level: "core",
    tags: ["Linked List", "Two Pointers"],
    prerequisiteIds: ["two-pointers"],
    problemSlugs: ["reverse-linked-list", "linked-list-cycle", "remove-nth-node-from-end-of-list", "merge-two-sorted-lists", "sort-list"],
    visualSlugs: [],
    pitfalls: [
      { zh: "删除或反转节点时先保存 next，避免链表断开后找不到后半段。", en: "Save next before deleting or reversing nodes, or the remaining list can be lost." },
    ],
    position: { x: 860, y: 280 },
  },
  {
    id: "stack",
    label: { zh: "栈与递归栈", en: "Stack & Call Stack" },
    summary: { zh: "用后进先出的结构处理括号、嵌套和未解决状态。", en: "Use LIFO order for brackets, nesting, and unresolved states." },
    pattern: { zh: "栈里只放还没有确定归宿的对象，遇到结算条件时弹出。", en: "Keep only unresolved items on the stack and pop them when a resolving condition appears." },
    level: "foundation",
    tags: ["Stack"],
    prerequisiteIds: ["arrays"],
    problemSlugs: ["valid-parentheses", "min-stack", "decode-string", "longest-valid-parentheses"],
    visualSlugs: [],
    pitfalls: [
      { zh: "栈元素通常要存索引或附加状态，而不只是存值。", en: "Stack entries often need indexes or extra state, not only values." },
    ],
    position: { x: 260, y: 460 },
  },
  {
    id: "monotonic-stack",
    label: { zh: "单调栈", en: "Monotonic Stack" },
    summary: { zh: "维护单调候选集合，快速找到下一个更大/更小边界。", en: "Maintain a monotonic candidate set to find next greater or smaller boundaries." },
    pattern: { zh: "新元素破坏单调性时，弹出的元素正好找到了答案边界。", en: "When a new item breaks monotonicity, popped items have found their answer boundary." },
    level: "advanced",
    tags: ["Monotonic Stack"],
    prerequisiteIds: ["stack", "arrays"],
    problemSlugs: ["daily-temperatures", "largest-rectangle-in-histogram", "trapping-rain-water"],
    visualSlugs: ["daily-temperatures"],
    pitfalls: [
      { zh: "栈里存下标通常比存值更有用，因为答案需要距离或宽度。", en: "Store indexes more often than values because answers usually need distance or width." },
    ],
    position: { x: 560, y: 540 },
  },
  {
    id: "tree-traversal",
    label: { zh: "树遍历", en: "Tree Traversal" },
    summary: { zh: "用 DFS/BFS 把局部子树信息汇总成全局答案。", en: "Use DFS/BFS to aggregate local subtree information into global answers." },
    pattern: { zh: "递归题先定义函数返回什么，层序题先定义队列里存什么。", en: "For recursion define the return value; for level order define what the queue stores." },
    level: "core",
    tags: ["Tree", "Depth-First Search", "Breadth-First Search"],
    prerequisiteIds: ["stack"],
    problemSlugs: ["maximum-depth-of-binary-tree", "binary-tree-level-order-traversal", "validate-binary-search-tree", "binary-tree-maximum-path-sum"],
    visualSlugs: [],
    pitfalls: [
      { zh: "很多树题同时有“返回给父节点的值”和“全局更新的答案”。", en: "Many tree problems have both a value returned upward and a globally updated answer." },
    ],
    position: { x: 860, y: 500 },
  },
  {
    id: "graph-search",
    label: { zh: "图搜索", en: "Graph Search" },
    summary: { zh: "把关系建模成节点与边，再用 BFS/DFS 控制访问顺序。", en: "Model relationships as nodes and edges, then control visitation with BFS/DFS." },
    pattern: { zh: "先决定图如何表示，再决定 visited 何时标记。", en: "Choose the graph representation first, then decide when visited is marked." },
    level: "core",
    tags: ["Graph", "Breadth-First Search", "Depth-First Search", "Matrix"],
    prerequisiteIds: ["tree-traversal"],
    problemSlugs: ["number-of-islands", "rotting-oranges", "course-schedule", "alien-dictionary"],
    visualSlugs: ["rotting-oranges"],
    pitfalls: [
      { zh: "BFS 通常入队时就标记 visited，避免同一节点重复入队。", en: "BFS usually marks visited on enqueue to avoid duplicate queue entries." },
    ],
    position: { x: 1160, y: 430 },
  },
  {
    id: "topological-sort",
    label: { zh: "拓扑排序", en: "Topological Sort" },
    summary: { zh: "在有向依赖关系中寻找合法顺序或判断环。", en: "Find a valid order or detect cycles in directed dependencies." },
    pattern: { zh: "入度为 0 的节点先处理，处理后释放它指向的后继。", en: "Process zero-indegree nodes first, then release their outgoing neighbors." },
    level: "advanced",
    tags: ["Topological Sort", "Graph"],
    prerequisiteIds: ["graph-search"],
    problemSlugs: ["course-schedule", "alien-dictionary"],
    visualSlugs: [],
    pitfalls: [
      { zh: "边方向要和“谁依赖谁”保持一致，否则入度含义会反。", en: "Keep edge direction consistent with dependency meaning, or indegrees invert." },
    ],
    position: { x: 1460, y: 430 },
  },
  {
    id: "backtracking",
    label: { zh: "回溯搜索", en: "Backtracking" },
    summary: { zh: "在选择树中尝试、撤销并剪掉不可能分支。", en: "Try choices, undo them, and prune impossible branches in a decision tree." },
    pattern: { zh: "每层只处理一个决策点，进入下一层前维护 path 与 used 状态。", en: "Handle one decision per depth and maintain path/used state before descending." },
    level: "core",
    tags: ["Backtracking"],
    prerequisiteIds: ["tree-traversal"],
    problemSlugs: ["permutations", "subsets", "combination-sum", "word-search", "n-queens"],
    visualSlugs: [],
    pitfalls: [
      { zh: "撤销选择必须和做选择完全对称。", en: "Undoing a choice must be perfectly symmetric with making it." },
    ],
    position: { x: 1160, y: 620 },
  },
  {
    id: "dynamic-programming",
    label: { zh: "动态规划", en: "Dynamic Programming" },
    summary: { zh: "把重复子问题沉淀成状态和转移。", en: "Turn overlapping subproblems into states and transitions." },
    pattern: { zh: "先写状态含义，再写转移来源，最后决定填表顺序。", en: "Define state meaning, transition sources, then table fill order." },
    level: "advanced",
    tags: ["Dynamic Programming"],
    prerequisiteIds: ["arrays", "prefix-sum"],
    problemSlugs: ["climbing-stairs", "house-robber", "coin-change", "minimum-path-sum", "longest-common-subsequence"],
    visualSlugs: ["minimum-path-sum"],
    pitfalls: [
      { zh: "状态定义不清时不要先写代码；先能解释 dp[i] 或 dp[i][j]。", en: "Do not code before the state is clear; first explain dp[i] or dp[i][j]." },
    ],
    position: { x: 860, y: -80 },
  },
  {
    id: "greedy",
    label: { zh: "贪心决策", en: "Greedy Choices" },
    summary: { zh: "用局部最优选择维护全局可行性。", en: "Maintain global feasibility through locally optimal choices." },
    pattern: { zh: "证明每次选择不会让未来更差，再用状态记录当前最远或最优边界。", en: "Prove each choice does not hurt the future, then track the current farthest or best boundary." },
    level: "advanced",
    tags: ["Greedy"],
    prerequisiteIds: ["arrays", "two-pointers"],
    problemSlugs: ["jump-game", "jump-game-ii", "partition-labels", "merge-intervals"],
    visualSlugs: [],
    pitfalls: [
      { zh: "能贪心不是因为“看起来合理”，而是因为可以交换或维护不变量。", en: "Greedy works through an exchange argument or invariant, not because it feels plausible." },
    ],
    position: { x: 860, y: 120 },
  },
  {
    id: "heap",
    label: { zh: "堆与优先级", en: "Heaps & Priority" },
    summary: { zh: "用优先队列持续取出当前最重要的候选。", en: "Use priority queues to repeatedly take the most important candidate." },
    pattern: { zh: "明确堆里保存的候选含义，并在弹出后补入新的候选。", en: "Define what each heap candidate means and push follow-up candidates after popping." },
    level: "advanced",
    tags: ["Heap", "Two Heaps"],
    prerequisiteIds: ["arrays"],
    problemSlugs: ["kth-largest-element-in-an-array", "top-k-frequent-elements", "find-median-from-data-stream", "merge-k-sorted-lists"],
    visualSlugs: [],
    pitfalls: [
      { zh: "固定大小堆和全量堆的复杂度不同，先确定只需要保留多少候选。", en: "Fixed-size heaps and full heaps have different complexity; decide how many candidates are needed." },
    ],
    position: { x: 1160, y: 80 },
  },
  {
    id: "ai-basics",
    label: { zh: "AI 算法入门", en: "AI Algorithm Basics" },
    summary: { zh: "从打分、概率、距离和注意力理解 AI 练习题。", en: "Understand AI exercises through scores, probabilities, distances, and attention." },
    pattern: { zh: "先跟踪数值流向，再确认稳定性、归一化和边界。", en: "Track value flow first, then check stability, normalization, and boundaries." },
    level: "foundation",
    tags: ["AI", "ML", "Deep Learning"],
    prerequisiteIds: ["arrays"],
    problemSlugs: ["logistic-regression-sigmoid", "knn-majority-vote", "kmeans-one-iteration", "scaled-dot-product-attention", "softmax-cross-entropy", "attention-mask-apply"],
    visualSlugs: [],
    pitfalls: [
      { zh: "AI 数值题优先检查维度、归一化和浮点稳定性。", en: "For AI numeric problems, check dimensions, normalization, and floating-point stability first." },
    ],
    position: { x: 0, y: -80 },
  },
];

export const LEARNING_RELATIONS: LearningRelation[] = [
  { id: "arrays-hashing", source: "arrays", target: "hashing", kind: "prerequisite", label: { zh: "先修", en: "Prereq" } },
  { id: "arrays-two-pointers", source: "arrays", target: "two-pointers", kind: "prerequisite", label: { zh: "先修", en: "Prereq" } },
  { id: "hashing-sliding-window", source: "hashing", target: "sliding-window", kind: "combine", label: { zh: "组合", en: "Combine" } },
  { id: "two-pointers-sliding-window", source: "two-pointers", target: "sliding-window", kind: "advance", label: { zh: "进阶", en: "Advance" } },
  { id: "arrays-prefix-sum", source: "arrays", target: "prefix-sum", kind: "advance", label: { zh: "进阶", en: "Advance" } },
  { id: "hashing-prefix-sum", source: "hashing", target: "prefix-sum", kind: "combine", label: { zh: "组合", en: "Combine" } },
  { id: "arrays-binary-search", source: "arrays", target: "binary-search", kind: "advance", label: { zh: "进阶", en: "Advance" } },
  { id: "two-pointers-linked-list", source: "two-pointers", target: "linked-list-pointers", kind: "advance", label: { zh: "迁移", en: "Transfer" } },
  { id: "arrays-stack", source: "arrays", target: "stack", kind: "prerequisite", label: { zh: "先修", en: "Prereq" } },
  { id: "stack-monotonic-stack", source: "stack", target: "monotonic-stack", kind: "advance", label: { zh: "进阶", en: "Advance" } },
  { id: "stack-tree", source: "stack", target: "tree-traversal", kind: "advance", label: { zh: "递归栈", en: "Call stack" } },
  { id: "tree-graph", source: "tree-traversal", target: "graph-search", kind: "advance", label: { zh: "泛化", en: "Generalize" } },
  { id: "graph-topo", source: "graph-search", target: "topological-sort", kind: "advance", label: { zh: "有向依赖", en: "Directed deps" } },
  { id: "tree-backtracking", source: "tree-traversal", target: "backtracking", kind: "advance", label: { zh: "选择树", en: "Decision tree" } },
  { id: "prefix-dp", source: "prefix-sum", target: "dynamic-programming", kind: "advance", label: { zh: "状态化", en: "State" } },
  { id: "arrays-dp", source: "arrays", target: "dynamic-programming", kind: "prerequisite", label: { zh: "先修", en: "Prereq" } },
  { id: "two-pointers-greedy", source: "two-pointers", target: "greedy", kind: "contrast", label: { zh: "易混", en: "Contrast" } },
  { id: "arrays-heap", source: "arrays", target: "heap", kind: "advance", label: { zh: "候选集", en: "Candidates" } },
  { id: "arrays-ai", source: "arrays", target: "ai-basics", kind: "prerequisite", label: { zh: "数值基础", en: "Numeric base" } },
];

export const LEARNING_TOPIC_BY_ID = Object.fromEntries(LEARNING_TOPICS.map((topic) => [topic.id, topic])) as Record<string, LearningTopic>;

function normalized(value: string): string {
  return value.trim().toLowerCase();
}

function topicTagSet(topic: LearningTopic): Set<string> {
  return new Set(topic.tags.map(normalized));
}

export function problemMatchesTopic(problem: TopicProblem, topic: LearningTopic): boolean {
  if (topic.problemSlugs.includes(problem.slug)) return true;
  const tags = topicTagSet(topic);
  return problem.tags.some((tag) => tags.has(normalized(tag)));
}

export function topicProblems<T extends TopicProblem>(problems: T[], topic: LearningTopic): T[] {
  return problems.filter((problem) => problemMatchesTopic(problem, topic));
}

export function recommendedTopicProblems<T extends TopicProblem>(problems: T[], topic: LearningTopic): T[] {
  const matches = topicProblems(problems, topic);
  const order = new Map(topic.problemSlugs.map((slug, index) => [slug, index]));
  return [...matches].sort((left, right) => {
    const leftOrder = order.get(left.slug) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = order.get(right.slug) ?? Number.MAX_SAFE_INTEGER;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    return left.slug.localeCompare(right.slug);
  });
}

export function topicCompletion(problems: ProblemListItem[], topic: LearningTopic) {
  const matches = topicProblems(problems, topic);
  const completed = matches.filter((problem) => problem.is_completed).length;
  const visual = matches.filter((problem) => hasAlgorithmVisualization(problem)).length;
  return {
    total: matches.length,
    completed,
    visual,
    percent: matches.length ? Math.round((completed / matches.length) * 100) : 0,
  };
}
