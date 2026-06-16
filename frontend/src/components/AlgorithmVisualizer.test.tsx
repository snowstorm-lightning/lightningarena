import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";

import { AlgorithmVisualizer } from "./AlgorithmVisualizer";
import { getAlgorithmVisualization } from "../lib/algorithmVisualizations";
import type { ProblemDetail } from "../lib/schemas";

const sortColorsProblem: ProblemDetail = {
  id: "p-sort",
  title: "Sort Colors",
  slug: "sort-colors",
  description: "Sort 0, 1, and 2 in-place.",
  difficulty: "MEDIUM",
  tags: ["Array", "Two Pointers", "Sorting"],
  time_limit: 1000,
  memory_limit: 256,
  hint: "Use three regions.",
  mode: "both",
  input_format: null,
  output_format: null,
  function_signature: null,
  total_submissions: 0,
  accepted_submissions: 0,
  ac_rate: 0,
  sample_testcases: [],
  created_at: "2026-06-16T00:00:00",
};

const seedProblemSlugs = [
  "two-sum", "add-two-numbers", "longest-substring-without-repeating-characters", "valid-parentheses", "alien-dictionary", "two-car-parking-lot",
  "maximum-subarray", "group-anagrams", "merge-intervals", "climbing-stairs", "container-with-most-water", "logistic-regression-sigmoid",
  "knn-majority-vote", "kmeans-one-iteration", "scaled-dot-product-attention", "softmax-cross-entropy", "attention-mask-apply", "longest-consecutive-sequence",
  "move-zeroes", "3sum", "trapping-rain-water", "find-all-anagrams-in-a-string", "subarray-sum-equals-k", "sliding-window-maximum",
  "minimum-window-substring", "rotate-array", "product-of-array-except-self", "first-missing-positive", "set-matrix-zeroes", "spiral-matrix",
  "rotate-image", "search-a-2d-matrix-ii", "intersection-of-two-linked-lists", "reverse-linked-list", "palindrome-linked-list", "linked-list-cycle",
  "linked-list-cycle-ii", "merge-two-sorted-lists", "remove-nth-node-from-end-of-list", "swap-nodes-in-pairs", "reverse-nodes-in-k-group", "copy-list-with-random-pointer",
  "sort-list", "merge-k-sorted-lists", "lru-cache", "binary-tree-inorder-traversal", "maximum-depth-of-binary-tree", "invert-binary-tree",
  "symmetric-tree", "diameter-of-binary-tree", "binary-tree-level-order-traversal", "convert-sorted-array-to-binary-search-tree", "validate-binary-search-tree", "kth-smallest-element-in-a-bst",
  "binary-tree-right-side-view", "flatten-binary-tree-to-linked-list", "construct-binary-tree-from-preorder-and-inorder-traversal", "path-sum-iii", "lowest-common-ancestor-of-a-binary-tree", "binary-tree-maximum-path-sum",
  "number-of-islands", "rotting-oranges", "course-schedule", "implement-trie-prefix-tree", "permutations", "subsets",
  "letter-combinations-of-a-phone-number", "combination-sum", "generate-parentheses", "word-search", "palindrome-partitioning", "n-queens",
  "search-insert-position", "search-a-2d-matrix", "find-first-and-last-position-of-element-in-sorted-array", "search-in-rotated-sorted-array", "find-minimum-in-rotated-sorted-array", "median-of-two-sorted-arrays",
  "min-stack", "decode-string", "daily-temperatures", "largest-rectangle-in-histogram", "kth-largest-element-in-an-array", "top-k-frequent-elements",
  "find-median-from-data-stream", "best-time-to-buy-and-sell-stock", "jump-game", "jump-game-ii", "partition-labels", "pascals-triangle",
  "house-robber", "perfect-squares", "coin-change", "word-break", "longest-increasing-subsequence", "maximum-product-subarray",
  "partition-equal-subset-sum", "longest-valid-parentheses", "unique-paths", "minimum-path-sum", "longest-palindromic-substring", "longest-common-subsequence",
  "edit-distance", "single-number", "majority-element", "sort-colors", "next-permutation", "find-the-duplicate-number",
];

test("renders an interactive visualization and advances steps", async () => {
  const user = userEvent.setup();
  render(<AlgorithmVisualizer problem={sortColorsProblem} locale="en" />);

  expect(screen.getByText("Sort Colors: Three-way Partition")).toBeInTheDocument();
  expect(screen.getByText("mid=0 sees 2")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("mid=0 sees 0")).toBeInTheDocument();
});

test("chooses solution-aligned templates for high-risk problems", () => {
  const cases = [
    {
      slug: "single-number",
      title: "Single Number",
      tags: ["Array", "Bit Manipulation"],
      template: "XOR Pair Cancellation",
    },
    {
      slug: "kth-largest-element-in-an-array",
      title: "Kth Largest Element in an Array",
      tags: ["Array", "Heap"],
      template: "Fixed-size Min Heap",
    },
    {
      slug: "maximum-depth-of-binary-tree",
      title: "Maximum Depth of Binary Tree",
      tags: ["Tree", "Depth-First Search"],
      template: "One plus the Deeper Child",
    },
    {
      slug: "binary-tree-inorder-traversal",
      title: "Binary Tree Inorder Traversal",
      tags: ["Stack", "Tree", "Depth-First Search", "Binary Tree"],
      template: "Left-Root-Right DFS",
    },
    {
      slug: "invert-binary-tree",
      title: "Invert Binary Tree",
      tags: ["Tree", "Depth-First Search", "Breadth-First Search"],
      template: "Recursively Swap Left and Right",
    },
    {
      slug: "symmetric-tree",
      title: "Symmetric Tree",
      tags: ["Tree", "Depth-First Search", "Breadth-First Search"],
      template: "Compare Mirror Pairs",
    },
    {
      slug: "diameter-of-binary-tree",
      title: "Diameter of Binary Tree",
      tags: ["Tree", "Depth-First Search"],
      template: "Return Depth and Update Diameter",
    },
    {
      slug: "binary-tree-level-order-traversal",
      title: "Binary Tree Level Order Traversal",
      tags: ["Tree", "Breadth-First Search", "Binary Tree"],
      template: "Queue Processes One Level at a Time",
    },
    {
      slug: "convert-sorted-array-to-binary-search-tree",
      title: "Convert Sorted Array to Binary Search Tree",
      tags: ["Array", "Divide and Conquer", "Tree", "Binary Search Tree"],
      template: "Recursive Middle Builds a Balanced BST",
    },
    {
      slug: "lru-cache",
      title: "LRU Cache",
      tags: ["Design", "Hash Table", "Linked List"],
      template: "LRU Map + Doubly Linked List",
    },
    {
      slug: "threshold-connectivity-review",
      title: "Threshold Connectivity Review",
      tags: ["Graph", "Offline", "DSU"],
      template: "Offline DSU Threshold Sweep",
    },
    {
      slug: "maximum-subarray",
      title: "Maximum Subarray",
      tags: ["Array", "Dynamic Programming"],
      template: "Kadane Current Segment",
    },
    {
      slug: "longest-consecutive-sequence",
      title: "Longest Consecutive Sequence",
      tags: ["Array", "Hash Table"],
      template: "Count Only from Sequence Starts",
    },
    {
      slug: "find-the-duplicate-number",
      title: "Find the Duplicate Number",
      tags: ["Array", "Two Pointers", "Binary Search"],
      template: "Floyd Cycle Entry Finds the Duplicate",
    },
    {
      slug: "trapping-rain-water",
      title: "Trapping Rain Water",
      tags: ["Array", "Two Pointers", "Dynamic Programming", "Stack"],
      template: "Two Walls Trap Water",
    },
    {
      slug: "sliding-window-maximum",
      title: "Sliding Window Maximum",
      tags: ["Array", "Queue", "Sliding Window", "Monotonic Queue"],
      template: "Monotonic Queue for Window Maximum",
    },
    {
      slug: "find-all-anagrams-in-a-string",
      title: "Find All Anagrams in a String",
      tags: ["Hash Table", "String", "Sliding Window"],
      template: "Fixed-length Counting Window",
    },
    {
      slug: "subarray-sum-equals-k",
      title: "Subarray Sum Equals K",
      tags: ["Array", "Hash Table", "Prefix Sum"],
      template: "Prefix Sum Counts Find Complements",
    },
    {
      slug: "rotate-array",
      title: "Rotate Array",
      tags: ["Array", "Math", "Two Pointers"],
      template: "Slice-based Right Rotation",
    },
    {
      slug: "product-of-array-except-self",
      title: "Product of Array Except Self",
      tags: ["Array", "Prefix Product"],
      template: "Left and Right Products",
    },
    {
      slug: "first-missing-positive",
      title: "First Missing Positive",
      tags: ["Array", "Hash Table"],
      template: "In-place Placement Finds the Gap",
    },
    {
      slug: "set-matrix-zeroes",
      title: "Set Matrix Zeroes",
      tags: ["Array", "Matrix"],
      template: "Record Zero Rows and Columns First",
    },
    {
      slug: "spiral-matrix",
      title: "Spiral Matrix",
      tags: ["Array", "Matrix", "Simulation"],
      template: "Four Boundaries Spiral Inward",
    },
    {
      slug: "rotate-image",
      title: "Rotate Image",
      tags: ["Array", "Matrix"],
      template: "Reverse Rows then Transpose",
    },
    {
      slug: "search-a-2d-matrix-ii",
      title: "Search a 2D Matrix II",
      tags: ["Array", "Binary Search", "Matrix"],
      template: "Top-right Staircase Search",
    },
    {
      slug: "search-a-2d-matrix",
      title: "Search a 2D Matrix",
      tags: ["Array", "Binary Search", "Matrix"],
      template: "Flattened Matrix Binary Search",
    },
    {
      slug: "search-in-rotated-sorted-array",
      title: "Search in Rotated Sorted Array",
      tags: ["Array", "Binary Search"],
      template: "Find the Sorted Half",
    },
    {
      slug: "find-first-and-last-position-of-element-in-sorted-array",
      title: "Find First and Last Position of Element in Sorted Array",
      tags: ["Array", "Binary Search"],
      template: "Two lower_bounds Find Both Ends",
    },
    {
      slug: "find-minimum-in-rotated-sorted-array",
      title: "Find Minimum in Rotated Sorted Array",
      tags: ["Array", "Binary Search"],
      template: "Compare Mid with Right Endpoint",
    },
    {
      slug: "median-of-two-sorted-arrays",
      title: "Median of Two Sorted Arrays",
      tags: ["Array", "Binary Search", "Divide and Conquer"],
      template: "Merge Then Read Median",
    },
    {
      slug: "next-permutation",
      title: "Next Permutation",
      tags: ["Array", "Two Pointers"],
      template: "Next Lexicographic Permutation",
    },
    {
      slug: "reverse-linked-list",
      title: "Reverse Linked List",
      tags: ["Linked List", "Recursion"],
      template: "Reverse next Pointers with prev/cur",
    },
    {
      slug: "palindrome-linked-list",
      title: "Palindrome Linked List",
      tags: ["Linked List", "Two Pointers", "Stack"],
      template: "Collect Values then Compare Ends",
    },
    {
      slug: "linked-list-cycle",
      title: "Linked List Cycle",
      tags: ["Linked List", "Two Pointers"],
      template: "Floyd Slow/Fast Cycle Detection",
    },
    {
      slug: "linked-list-cycle-ii",
      title: "Linked List Cycle II",
      tags: ["Linked List", "Two Pointers"],
      template: "Floyd Finds the Cycle Entry",
    },
    {
      slug: "merge-two-sorted-lists",
      title: "Merge Two Sorted Lists",
      tags: ["Linked List", "Recursion", "Two Pointers"],
      template: "Dummy Tail Appends the Smaller Node",
    },
    {
      slug: "remove-nth-node-from-end-of-list",
      title: "Remove Nth Node From End of List",
      tags: ["Linked List", "Two Pointers"],
      template: "Fast/Slow Keep an n-node Gap",
    },
    {
      slug: "swap-nodes-in-pairs",
      title: "Swap Nodes in Pairs",
      tags: ["Linked List", "Recursion"],
      template: "Swap the Two Nodes after prev",
    },
    {
      slug: "reverse-nodes-in-k-group",
      title: "Reverse Nodes in k-Group",
      tags: ["Linked List", "Recursion"],
      template: "Reverse Complete Groups of k",
    },
    {
      slug: "intersection-of-two-linked-lists",
      title: "Intersection of Two Linked Lists",
      tags: ["Linked List", "Two Pointers"],
      template: "Two Pointers Switch Heads to Align Lengths",
    },
    {
      slug: "copy-list-with-random-pointer",
      title: "Copy List with Random Pointer",
      tags: ["Linked List", "Hash Table"],
      template: "Clone Map Connects next/random",
    },
    {
      slug: "sort-list",
      title: "Sort List",
      tags: ["Linked List", "Two Pointers", "Sorting", "Merge Sort"],
      template: "Read Values, Sort, Rebuild",
    },
    {
      slug: "merge-k-sorted-lists",
      title: "Merge K Sorted Lists",
      tags: ["Linked List", "Heap", "Divide and Conquer"],
      template: "Min-heap K-way Merge",
    },
    {
      slug: "min-stack",
      title: "Min Stack",
      tags: ["Stack", "Design"],
      template: "Value Stack + Minimum Stack",
    },
    {
      slug: "largest-rectangle-in-histogram",
      title: "Largest Rectangle in Histogram",
      tags: ["Array", "Stack", "Monotonic Stack"],
      template: "Increasing Stack Settles Rectangles",
    },
    {
      slug: "top-k-frequent-elements",
      title: "Top K Frequent Elements",
      tags: ["Array", "Hash Table", "Heap", "Bucket Sort"],
      template: "Count Frequencies then Take Top K",
    },
    {
      slug: "find-median-from-data-stream",
      title: "Find Median from Data Stream",
      tags: ["Two Heaps", "Design", "Heap", "Data Stream"],
      template: "Two Heaps Balance the Median",
    },
    {
      slug: "best-time-to-buy-and-sell-stock",
      title: "Best Time to Buy and Sell Stock",
      tags: ["Array", "Dynamic Programming"],
      template: "Running Minimum Buy Price",
    },
    {
      slug: "jump-game",
      title: "Jump Game",
      tags: ["Array", "Greedy", "Dynamic Programming"],
      template: "Farthest Reach Boundary",
    },
    {
      slug: "jump-game-ii",
      title: "Jump Game II",
      tags: ["Array", "Greedy", "Dynamic Programming"],
      template: "Layered Jump Range Expansion",
    },
    {
      slug: "house-robber",
      title: "House Robber",
      tags: ["Array", "Dynamic Programming"],
      template: "Rob or Skip Rolling State",
    },
    {
      slug: "perfect-squares",
      title: "Perfect Squares",
      tags: ["Math", "Dynamic Programming", "Breadth-First Search"],
      template: "Perfect Squares DP",
    },
    {
      slug: "coin-change",
      title: "Coin Change",
      tags: ["Array", "Dynamic Programming", "Breadth-First Search"],
      template: "Minimum Coins by Amount DP",
    },
    {
      slug: "word-break",
      title: "Word Break",
      tags: ["Hash Table", "String", "Dynamic Programming", "Trie"],
      template: "Prefix Segmentation DP",
    },
    {
      slug: "partition-equal-subset-sum",
      title: "Partition Equal Subset Sum",
      tags: ["Array", "Dynamic Programming", "Knapsack"],
      template: "Boolean Knapsack for Half Sum",
    },
    {
      slug: "longest-valid-parentheses",
      title: "Longest Valid Parentheses",
      tags: ["String", "Stack", "Dynamic Programming"],
      template: "Index Stack with Invalid Baseline",
    },
    {
      slug: "minimum-window-substring",
      title: "Minimum Window Substring",
      tags: ["String", "Hash Table", "Sliding Window"],
      template: "Coverage Counting Window",
    },
    {
      slug: "decode-string",
      title: "Decode String",
      tags: ["String", "Stack", "Recursion"],
      template: "Stack of Prefix and Repeat Count",
    },
    {
      slug: "partition-labels",
      title: "Partition Labels",
      tags: ["String", "Greedy", "Hash Table", "Two Pointers"],
      template: "Close Partitions by Last Occurrence",
    },
    {
      slug: "number-of-islands",
      title: "Number of Islands",
      tags: ["Array", "Depth-First Search", "Breadth-First Search", "Matrix"],
      template: "Flood-fill Each New Land Cell",
    },
    {
      slug: "course-schedule",
      title: "Course Schedule",
      tags: ["Depth-First Search", "Breadth-First Search", "Graph", "Topological Sort"],
      template: "Course Indegree Topological Sort",
    },
    {
      slug: "implement-trie-prefix-tree",
      title: "Implement Trie Prefix Tree",
      tags: ["Hash Table", "String", "Design", "Trie"],
      template: "Character Path with Terminal Marker",
    },
    {
      slug: "path-sum-iii",
      title: "Path Sum III",
      tags: ["Tree", "Depth-First Search", "Prefix Sum"],
      template: "Tree Prefix Sum Backtracking",
    },
    {
      slug: "flatten-binary-tree-to-linked-list",
      title: "Flatten Binary Tree to Linked List",
      tags: ["Linked List", "Stack", "Tree", "Depth-First Search"],
      template: "Reverse Preorder Rewires Right Chain",
    },
    {
      slug: "validate-binary-search-tree",
      title: "Validate Binary Search Tree",
      tags: ["Tree", "Depth-First Search", "Binary Search Tree"],
      template: "Recursive Lower/Upper Bounds",
    },
    {
      slug: "kth-smallest-element-in-a-bst",
      title: "Kth Smallest Element in a BST",
      tags: ["Tree", "Depth-First Search", "Binary Search Tree"],
      template: "Inorder Finds the kth BST Value",
    },
    {
      slug: "binary-tree-right-side-view",
      title: "Binary Tree Right Side View",
      tags: ["Tree", "Depth-First Search", "Breadth-First Search"],
      template: "Last Node of Each Level",
    },
    {
      slug: "construct-binary-tree-from-preorder-and-inorder-traversal",
      title: "Construct Binary Tree from Preorder and Inorder Traversal",
      tags: ["Array", "Hash Table", "Divide and Conquer", "Tree"],
      template: "Preorder Root and Inorder Split",
    },
    {
      slug: "lowest-common-ancestor-of-a-binary-tree",
      title: "Lowest Common Ancestor of a Binary Tree",
      tags: ["Tree", "Depth-First Search", "Binary Tree"],
      template: "Left and Right Return Target Hits",
    },
    {
      slug: "binary-tree-maximum-path-sum",
      title: "Binary Tree Maximum Path Sum",
      tags: ["Dynamic Programming", "Tree", "Depth-First Search"],
      template: "One-side Gain and Split Path",
    },
    {
      slug: "permutations",
      title: "Permutations",
      tags: ["Array", "Backtracking"],
      template: "Sorted Permutation Enumeration",
    },
    {
      slug: "subsets",
      title: "Subsets",
      tags: ["Array", "Backtracking", "Bit Manipulation"],
      template: "Include or Exclude Each Number",
    },
    {
      slug: "letter-combinations-of-a-phone-number",
      title: "Letter Combinations of a Phone Number",
      tags: ["String", "Backtracking"],
      template: "Digit Mapping Builds Prefixes",
    },
    {
      slug: "combination-sum",
      title: "Combination Sum",
      tags: ["Array", "Backtracking"],
      template: "Remaining Target with start Avoids Duplicates",
    },
    {
      slug: "generate-parentheses",
      title: "Generate Parentheses",
      tags: ["String", "Backtracking"],
      template: "Backtracking with Open/Close Counts",
    },
    {
      slug: "word-search",
      title: "Word Search",
      tags: ["Array", "Backtracking", "Matrix"],
      template: "Grid DFS Matches the Word",
    },
    {
      slug: "palindrome-partitioning",
      title: "Palindrome Partitioning",
      tags: ["String", "Dynamic Programming", "Backtracking"],
      template: "Split by Palindromic Prefixes",
    },
    {
      slug: "n-queens",
      title: "N-Queens",
      tags: ["Array", "Backtracking"],
      template: "Prune by Column and Two Diagonals",
    },
    {
      slug: "longest-palindromic-substring",
      title: "Longest Palindromic Substring",
      tags: ["String", "Dynamic Programming", "Two Pointers"],
      template: "Expand Around Centers",
    },
    {
      slug: "pascals-triangle",
      title: "Pascal's Triangle",
      tags: ["Array", "Dynamic Programming"],
      template: "Adjacent Sums Build the Next Row",
    },
    {
      slug: "unique-paths",
      title: "Unique Paths",
      tags: ["Math", "Dynamic Programming", "Combinatorics"],
      template: "Combinatorics Counts the Paths",
    },
    {
      slug: "longest-common-subsequence",
      title: "Longest Common Subsequence",
      tags: ["String", "Dynamic Programming"],
      template: "One-row Rolling LCS",
    },
    {
      slug: "edit-distance",
      title: "Edit Distance",
      tags: ["String", "Dynamic Programming"],
      template: "One-row Edit Distance",
    },
    {
      slug: "longest-increasing-subsequence",
      title: "Longest Increasing Subsequence",
      tags: ["Array", "Dynamic Programming", "Binary Search"],
      template: "Binary Search on Tails",
    },
    {
      slug: "maximum-product-subarray",
      title: "Maximum Product Subarray",
      tags: ["Array", "Dynamic Programming"],
      template: "Track Max and Min Products",
    },
    {
      slug: "majority-element",
      title: "Majority Element",
      tags: ["Array", "Counting"],
      template: "Boyer-Moore Vote Cancellation",
    },
    {
      slug: "scaled-dot-product-attention",
      title: "Scaled Dot-Product Attention",
      tags: ["AI", "Deep Learning", "MHA"],
      template: "Scaled Dot-product Attention Numeric Flow",
    },
    {
      slug: "attention-mask-apply",
      title: "Attention Mask Apply",
      tags: ["AI", "Deep Learning", "MHA", "Softmax"],
      template: "Masked Stable Softmax",
    },
    {
      slug: "knn-majority-vote",
      title: "KNN Majority Vote",
      tags: ["AI", "ML", "KNN"],
      template: "Squared-distance Ranking Vote",
    },
    {
      slug: "kmeans-one-iteration",
      title: "KMeans One Iteration",
      tags: ["AI", "ML", "KMeans"],
      template: "One Assignment Pass with Fixed Centroids",
    },
    {
      slug: "softmax-cross-entropy",
      title: "Softmax Cross Entropy",
      tags: ["AI", "ML", "Softmax"],
      template: "Stable Softmax then Negative Log",
    },
    {
      slug: "logistic-regression-sigmoid",
      title: "Logistic Regression Sigmoid",
      tags: ["AI", "ML", "Logistic Regression"],
      template: "Linear Score to Stable Sigmoid",
    },
  ];

  for (const item of cases) {
    const demo = getAlgorithmVisualization({ slug: item.slug, title: item.title, tags: item.tags });
    expect(demo?.templateName?.en).toBe(item.template);
    expect(demo?.steps.length).toBeGreaterThanOrEqual(2);
  }
});

test("keeps all seeded problems on curated or specific demo visualizations", () => {
  const templateSlugs = seedProblemSlugs.filter((slug) => {
    const demo = getAlgorithmVisualization({ slug, title: slug, tags: [] });
    return !demo || demo.source === "template";
  });

  expect(templateSlugs).toEqual([]);
});

test("keeps high-risk visualizations anchored to the original input shape", () => {
  const matrixDemo = getAlgorithmVisualization({ slug: "search-a-2d-matrix", title: "Search a 2D Matrix", tags: ["Matrix", "Binary Search"] });
  if (!matrixDemo) throw new Error("missing matrix visualization");
  const matrixGrids = matrixDemo.steps.flatMap((step) => (step.grid ? [step.grid] : []));
  expect(matrixGrids.every((grid) => grid.length === 3 && grid.every((row) => row.length === 4))).toBe(true);
  expect(matrixDemo.steps[0].grid?.flat().some((cell) => cell.state === "match")).toBe(false);

  const windowDemo = getAlgorithmVisualization({ slug: "minimum-window-substring", title: "Minimum Window Substring", tags: ["Sliding Window"] });
  if (!windowDemo) throw new Error("missing minimum-window visualization");
  const charSteps = windowDemo.steps.filter((step) => step.chars?.length);
  expect(charSteps.every((step) => step.chars?.length === 13)).toBe(true);
  expect(windowDemo.steps.at(-1)?.window).toEqual({ start: 9, end: 12 });

  const queensDemo = getAlgorithmVisualization({ slug: "n-queens", title: "N-Queens", tags: ["Backtracking"] });
  if (!queensDemo) throw new Error("missing n-queens visualization");
  const queenGrids = queensDemo.steps.flatMap((step) => (step.grid ? [step.grid] : []));
  expect(queenGrids.every((grid) => grid.length === 4 && grid.every((row) => row.length === 4))).toBe(true);
  expect(queenGrids.at(-1)?.flat().filter((cell) => cell.value === "Q")).toHaveLength(4);

  const productDemo = getAlgorithmVisualization({ slug: "product-of-array-except-self", title: "Product of Array Except Self", tags: ["Array"] });
  if (!productDemo) throw new Error("missing product visualization");
  expect(productDemo.steps.at(-1)?.array?.map((cell) => cell.value)).toEqual(["1", "2", "3", "4"]);
  expect(productDemo.steps.at(-1)?.variables?.find((item) => item.name === "answer")?.value).toBe("[24,12,8,6]");

  const medianDemo = getAlgorithmVisualization({ slug: "median-of-two-sorted-arrays", title: "Median of Two Sorted Arrays", tags: ["Array"] });
  if (!medianDemo) throw new Error("missing median visualization");
  expect(medianDemo.steps.map((step) => step.array?.map((cell) => cell.value)).filter(Boolean)).toEqual([
    ["1", "2", "3"],
    ["1", "2", "3"],
    ["1", "2", "3"],
  ]);

  for (const slug of ["longest-common-subsequence", "edit-distance"]) {
    const demo = getAlgorithmVisualization({ slug, title: slug, tags: ["Dynamic Programming"] });
    if (!demo) throw new Error(`missing ${slug} visualization`);
    expect(demo.steps.every((step) => step.dp?.length && step.dpCols?.length === 4)).toBe(true);
  }
});

test("keeps local teaching inputs aligned with curated step state", () => {
  const demo = getAlgorithmVisualization({
    slug: "single-number",
    title: "Single Number",
    tags: ["Array", "Bit Manipulation"],
    sample_testcases: [{ input: "[2,2,1]", output: "1" }],
  });

  expect(demo?.input).toBe("[4,1,2,1,2]");
  expect(demo?.steps[1].array?.map((cell) => cell.value)).toEqual(["4", "1", "2", "1", "2"]);
});

test("renders find duplicate number as Floyd pointer mapping", async () => {
  const user = userEvent.setup();
  const problem: ProblemDetail = {
    ...sortColorsProblem,
    id: "p-duplicate",
    title: "Find the Duplicate Number",
    slug: "find-the-duplicate-number",
    tags: ["Array", "Two Pointers", "Binary Search"],
  };

  render(<AlgorithmVisualizer problem={problem} locale="en" />);

  expect(screen.getByText("Find the Duplicate Number: Floyd Cycle Entry Finds the Duplicate")).toBeInTheDocument();
  expect(screen.getByText("0:1")).toBeInTheDocument();
  expect(screen.getByText("1:3")).toBeInTheDocument();
  expect(screen.getByText("edge: i -> nums[i]")).toBeInTheDocument();
  expect(screen.queryByText("Define the search interval")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("slow = fast = nums[0] = 1")).toBeInTheDocument();
  expect(screen.getByText("Both pointers stand at node 1.")).toBeInTheDocument();
});

test("renders single-number as step-by-step bit cancellation", async () => {
  const user = userEvent.setup();
  const problem: ProblemDetail = {
    ...sortColorsProblem,
    id: "p-single",
    title: "Single Number",
    slug: "single-number",
    tags: ["Array", "Bit Manipulation"],
  };

  render(<AlgorithmVisualizer problem={problem} locale="en" />);

  expect(screen.getByText("Single Number: XOR Pair Cancellation")).toBeInTheDocument();
  expect(screen.getByText("acc = 0")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("Read 4")).toBeInTheDocument();
  expect(screen.getByText("acc before")).toBeInTheDocument();
  expect(screen.getByText("acc after")).toBeInTheDocument();
  expect(screen.getByText("acc: 000 -> 100.")).toBeInTheDocument();
});

test("renders alien dictionary with indegree queue and emitted order", async () => {
  const user = userEvent.setup();
  const problem: ProblemDetail = {
    ...sortColorsProblem,
    id: "p-alien",
    title: "Alien Dictionary",
    slug: "alien-dictionary",
    tags: ["Graph", "Topological Sort", "Breadth-First Search"],
  };

  render(<AlgorithmVisualizer problem={problem} locale="en" />);

  expect(screen.getByText("Alien Dictionary: Alien Dictionary Topological Sort")).toBeInTheDocument();
  expect(screen.getByText("t -> f")).toBeInTheDocument();
  expect(screen.getByText("Queue")).toBeInTheDocument();
  expect(screen.getByText("Order")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("pop w; indegree[e]--")).toBeInTheDocument();
  expect(screen.getByText("e: 1 -> 0")).toBeInTheDocument();
});

test("renders solution-generated visualization for a new imported problem", async () => {
  const user = userEvent.setup();
  const problem: ProblemDetail = {
    ...sortColorsProblem,
    id: "p-threshold",
    title: "Threshold Connectivity Review",
    slug: "threshold-connectivity-review",
    tags: ["Graph", "Offline", "DSU"],
    visualization: {
      kind: "graph",
      title: "Offline DSU Sweep",
      subtitle: "Sort edges and queries by threshold, then union allowed edges.",
      invariant: "Before answering a query, DSU contains exactly edges with weight <= limit.",
      input: "n=4, edges=[(2,3,1),(3,4,1),(1,2,100)], query=(1,4,1)",
      complexity: "O((M + Q) log M)",
      steps: [
        {
          title: "Sort by threshold",
          description: "Process the smallest query first and keep edges sorted.",
          state: {
            table: { "query limit": "1", "edge pointer": "0" },
            queue: ["(1,4,1)"],
          },
        },
        {
          title: "Union allowed edges",
          description: "Edges with weight 1 join nodes 2-3-4.",
          state: {
            array: [
              { value: "1", state: "muted" },
              { value: "2", state: "done" },
              { value: "3", state: "done" },
              { value: "4", state: "done" },
            ],
            pointers: [{ index: 1, label: "find(1)" }, { index: 3, label: "find(4)" }],
            result: "not connected",
          },
        },
      ],
    },
  };

  render(<AlgorithmVisualizer problem={problem} locale="en" />);

  expect(screen.getByText("Template")).toBeInTheDocument();
  expect(screen.getByText("Solution-generated")).toBeInTheDocument();
  expect(screen.getByText("Offline DSU Sweep")).toBeInTheDocument();
  expect(screen.getByText("query limit")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("Union allowed edges")).toBeInTheDocument();
  expect(screen.getByText("not connected")).toBeInTheDocument();
});

test("renders problem-specific operation, decision, and delta guidance", async () => {
  const user = userEvent.setup();
  const problem: ProblemDetail = {
    ...sortColorsProblem,
    id: "p-lru",
    title: "LRU Cache",
    slug: "lru-cache",
    tags: ["Design", "Hash Table", "Linked List"],
  };

  render(<AlgorithmVisualizer problem={problem} locale="en" />);

  expect(screen.getByText("Problem-specific")).toBeInTheDocument();
  expect(screen.getByText("LRU Cache: LRU Map + Doubly Linked List")).toBeInTheDocument();
  expect(screen.getByText("map[1]=node; insert front")).toBeInTheDocument();
  expect(screen.getByText("Capacity is not full, so no eviction is needed.")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("get(1) refreshes recency")).toBeInTheDocument();
  expect(screen.getByText("remove(1); insert front")).toBeInTheDocument();
  expect(screen.getByText("return 1")).toBeInTheDocument();
});

test("renders generated graph and dsu panes from imported visualization specs", async () => {
  const user = userEvent.setup();
  const problem: ProblemDetail = {
    ...sortColorsProblem,
    id: "p-dsu",
    title: "Connectivity Review",
    slug: "connectivity-review",
    tags: ["Graph", "DSU"],
    visualization: {
      kind: "graph",
      title: "Union Find Walkthrough",
      subtitle: "Union edges before answering the query.",
      invariant: "Parent roots encode current components.",
      input: "n=3, edge=(1,2), query=(1,3)",
      complexity: "O(alpha(n)) per union/find",
      steps: [
        {
          title: "Union one edge",
          description: "Join 1 and 2.",
          operation: "union(1, 2)",
          decision: "The edge is allowed by the current query.",
          delta: "parent[2] = 1",
          state: {
            graph: {
              nodes: [{ id: "1", state: "done" }, { id: "2", state: "done" }, { id: "3", state: "muted" }],
              edges: [{ from: "1", to: "2", label: "allowed", state: "done" }],
              frontier: ["1-2"],
            },
            dsu: [{ node: "1", parent: "1" }, { node: "2", parent: "1", state: "done" }, { node: "3", parent: "3" }],
          },
        },
        {
          title: "Compare roots",
          description: "1 and 3 are still disconnected.",
          operation: "find(1) == find(3)",
          decision: "Roots differ.",
          delta: "answer=false",
          state: {
            dsu: [{ node: "1", parent: "1", state: "active" }, { node: "3", parent: "3", state: "active" }],
            result: "false",
          },
        },
      ],
    },
  };

  render(<AlgorithmVisualizer problem={problem} locale="en" />);

  expect(screen.getByText("Solution-matched")).toBeInTheDocument();
  expect(screen.getByText("union(1, 2)")).toBeInTheDocument();
  expect(screen.getByText("parent[2] = 1")).toBeInTheDocument();
  expect(screen.getByText("1 -> 2 (allowed)")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("find(1) == find(3)")).toBeInTheDocument();
  expect(screen.getByText("false")).toBeInTheDocument();
});

test("renders generated bitRows and topo state from agent visualization specs", async () => {
  const user = userEvent.setup();
  const problem: ProblemDetail = {
    ...sortColorsProblem,
    id: "p-generated-bit-topo",
    title: "Generated Trace",
    slug: "generated-trace",
    tags: ["Graph", "Bit Manipulation"],
    visualization: {
      kind: "bit",
      title: "Generated XOR and Topo Trace",
      subtitle: "Trace compact bit state and a dependency queue.",
      invariant: "State panes explain the current operation.",
      input: "[1,1], A->B",
      complexity: "O(n)",
      steps: [
        {
          title: "Cancel one pair",
          description: "The second 1 cancels the first 1.",
          operation: "acc = 1 ^ 1",
          decision: "Equal values cancel under XOR.",
          delta: "acc becomes 0",
          state: {
            bitRows: [
              { label: "acc before", decimal: "1", bits: "001" },
              { label: "x", decimal: "1", bits: "001", changedBits: [2], state: "active" },
              { label: "acc after", decimal: "0", bits: "000", changedBits: [2], state: "done" },
            ],
          },
        },
        {
          title: "Release dependency",
          description: "A releases B.",
          operation: "pop A; indegree[B]--",
          decision: "B can enter the queue when indegree is 0.",
          delta: "B: 1 -> 0",
          state: {
            topo: {
              nodes: [{ id: "A", indegree: 0, state: "done" }, { id: "B", indegree: 0, state: "active" }],
              edges: [{ from: "A", to: "B", state: "done" }],
              current: "A",
              released: [{ node: "B", before: 1, after: 0, state: "done" }],
              queue: ["B"],
              order: ["A"],
            },
          },
        },
      ],
    },
  };

  render(<AlgorithmVisualizer problem={problem} locale="en" />);

  expect(screen.getByText("Solution-matched")).toBeInTheDocument();
  expect(screen.getByText("acc before")).toBeInTheDocument();
  expect(screen.getByText("acc after")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("pop A; indegree[B]--")).toBeInTheDocument();
  expect(screen.getAllByText("B: 1 -> 0").length).toBeGreaterThan(0);
  expect(screen.getByText("A -> B")).toBeInTheDocument();
});

test("renders compact metadata labels and uneven generated grids without crashing", async () => {
  const user = userEvent.setup();
  const problem: ProblemDetail = {
    ...sortColorsProblem,
    id: "p-generated-layout",
    title: "Generated Layout",
    slug: "generated-layout",
    tags: ["Dynamic Programming", "Matrix"],
    visualization: {
      kind: "dp",
      title: "Generated Layout Trace",
      subtitle: "Exercise uneven panes.",
      invariant: "Rows can have different logical lengths.",
      input: "ragged grid and one-row dp",
      complexity: "O(n)",
      steps: [
        {
          title: "Show ragged grid",
          description: "The renderer pads missing cells so rows stay aligned.",
          operation: "render grid",
          decision: "Missing cells are muted placeholders.",
          delta: "layout remains rectangular",
          state: {
            grid: [[1, 2, 3], [4]],
          },
        },
        {
          title: "Show labeled one-row DP",
          description: "Column labels still align when the table has one row.",
          operation: "render dp",
          decision: "Labels define the visual column count.",
          delta: "active cell is highlighted",
          state: {
            dp: [[1, null, 3], [4]],
            rows: ["r0", "r1"],
            cols: ["", "a", "b"],
            activeCell: { row: 1, col: 0 },
            dependencies: [{ row: 0, col: 2 }],
          },
        },
      ],
    },
  };

  const { container } = render(<AlgorithmVisualizer problem={problem} locale="en" />);

  expect(screen.getByText("Source")).toBeInTheDocument();
  expect(screen.getByText("Input")).toBeInTheDocument();
  expect(screen.getByText("Invariant")).toBeInTheDocument();
  expect(screen.getByText("Show ragged grid")).toBeInTheDocument();
  expect(screen.getByText("layout remains rectangular")).toBeInTheDocument();
  expect(container.querySelectorAll(".visual-demo-meta-item")).toHaveLength(4);
  expect(container.querySelectorAll(".visual-demo-meta-item.compact")).toHaveLength(2);

  const grid = container.querySelector(".visual-grid:not(.dp-grid)") as HTMLElement;
  expect(grid.style.getPropertyValue("--visual-cols")).toBe("3");
  expect(grid.querySelectorAll(".visual-cell.muted")).toHaveLength(2);

  await user.click(screen.getByRole("button", { name: "Next" }));

  expect(screen.getByText("Show labeled one-row DP")).toBeInTheDocument();
  expect(screen.getByText("active cell is highlighted")).toBeInTheDocument();
  const dpGrid = container.querySelector(".dp-grid") as HTMLElement;
  expect(dpGrid.style.getPropertyValue("--visual-cols")).toBe("4");
  expect(dpGrid.querySelectorAll(".visual-cell.active")).toHaveLength(1);
  expect(dpGrid.querySelectorAll(".visual-cell.candidate")).toHaveLength(1);
  expect(dpGrid.querySelectorAll(".visual-cell.muted")).toHaveLength(3);
});
