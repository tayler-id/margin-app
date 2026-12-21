/**
 * Plans a real PostgreSQL 18.6 gave on 2026-11-12, for orders with 100,000 rows, as psql printed
 * them (M23.3). `make review-live` takes the same five again from a throwaway PostgreSQL and runs
 * the rules over what it gets, so a field a later PostgreSQL renames shows there.
 */

/** EXPLAIN (ANALYZE, FORMAT JSON) SELECT id FROM orders WHERE region = 1 AND zone = 1; where zone always equals region, so the planner's guess is far too low. */
export const estimatePlan = `[
  {
    "Plan": {
      "Node Type": "Seq Scan",
      "Parallel Aware": false,
      "Async Capable": false,
      "Relation Name": "orders",
      "Alias": "orders",
      "Startup Cost": 0.00,
      "Total Cost": 2735.00,
      "Plan Rows": 11,
      "Plan Width": 8,
      "Actual Startup Time": 0.004,
      "Actual Total Time": 3.390,
      "Actual Rows": 1000.00,
      "Actual Loops": 1,
      "Disabled": false,
      "Filter": "((region = 1) AND (zone = 1))",
      "Rows Removed by Filter": 99000,
      "Shared Hit Blocks": 1235,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning": {
      "Shared Hit Blocks": 69,
      "Shared Read Blocks": 4,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning Time": 0.170,
    "Triggers": [
    ],
    "Execution Time": 3.424
  }
]`;

/** EXPLAIN (FORMAT JSON) SELECT id FROM orders WHERE user_id = 7; with no ANALYZE, so it holds what was planned and nothing that happened. */
export const plainPlan = `[
  {
    "Plan": {
      "Node Type": "Seq Scan",
      "Parallel Aware": false,
      "Async Capable": false,
      "Relation Name": "orders",
      "Alias": "orders",
      "Startup Cost": 0.00,
      "Total Cost": 2485.00,
      "Plan Rows": 20,
      "Plan Width": 8,
      "Disabled": false,
      "Filter": "(user_id = 7)"
    }
  }
]`;

/** SET work_mem = '64kB'; EXPLAIN (ANALYZE, FORMAT JSON) SELECT id, note FROM orders ORDER BY note, id; */
export const sortPlan = `[
  {
    "Plan": {
      "Node Type": "Sort",
      "Parallel Aware": false,
      "Async Capable": false,
      "Startup Cost": 20798.32,
      "Total Cost": 21048.32,
      "Plan Rows": 100000,
      "Plan Width": 49,
      "Actual Startup Time": 19.758,
      "Actual Total Time": 23.366,
      "Actual Rows": 100000.00,
      "Actual Loops": 1,
      "Disabled": false,
      "Sort Key": ["note", "id"],
      "Sort Method": "external merge",
      "Sort Space Used": 5848,
      "Sort Space Type": "Disk",
      "Shared Hit Blocks": 1241,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 2176,
      "Temp Written Blocks": 2351,
      "Plans": [
        {
          "Node Type": "Seq Scan",
          "Parent Relationship": "Outer",
          "Parallel Aware": false,
          "Async Capable": false,
          "Relation Name": "orders",
          "Alias": "orders",
          "Startup Cost": 0.00,
          "Total Cost": 2235.00,
          "Plan Rows": 100000,
          "Plan Width": 49,
          "Actual Startup Time": 0.004,
          "Actual Total Time": 3.969,
          "Actual Rows": 100000.00,
          "Actual Loops": 1,
          "Disabled": false,
          "Shared Hit Blocks": 1235,
          "Shared Read Blocks": 0,
          "Shared Dirtied Blocks": 0,
          "Shared Written Blocks": 0,
          "Local Hit Blocks": 0,
          "Local Read Blocks": 0,
          "Local Dirtied Blocks": 0,
          "Local Written Blocks": 0,
          "Temp Read Blocks": 0,
          "Temp Written Blocks": 0
        }
      ]
    },
    "Planning": {
      "Shared Hit Blocks": 84,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning Time": 0.113,
    "Triggers": [
    ],
    "Execution Time": 30.544
  }
]`;

/** The same sort with work_mem = '64MB'. */
export const memorySortPlan = `[
  {
    "Plan": {
      "Node Type": "Sort",
      "Parallel Aware": false,
      "Async Capable": false,
      "Startup Cost": 10539.82,
      "Total Cost": 10789.82,
      "Plan Rows": 100000,
      "Plan Width": 49,
      "Actual Startup Time": 8.072,
      "Actual Total Time": 9.698,
      "Actual Rows": 100000.00,
      "Actual Loops": 1,
      "Disabled": false,
      "Sort Key": ["note", "id"],
      "Sort Method": "quicksort",
      "Sort Space Used": 10104,
      "Sort Space Type": "Memory",
      "Shared Hit Blocks": 1241,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0,
      "Plans": [
        {
          "Node Type": "Seq Scan",
          "Parent Relationship": "Outer",
          "Parallel Aware": false,
          "Async Capable": false,
          "Relation Name": "orders",
          "Alias": "orders",
          "Startup Cost": 0.00,
          "Total Cost": 2235.00,
          "Plan Rows": 100000,
          "Plan Width": 49,
          "Actual Startup Time": 0.004,
          "Actual Total Time": 3.973,
          "Actual Rows": 100000.00,
          "Actual Loops": 1,
          "Disabled": false,
          "Shared Hit Blocks": 1235,
          "Shared Read Blocks": 0,
          "Shared Dirtied Blocks": 0,
          "Shared Written Blocks": 0,
          "Local Hit Blocks": 0,
          "Local Read Blocks": 0,
          "Local Dirtied Blocks": 0,
          "Local Written Blocks": 0,
          "Temp Read Blocks": 0,
          "Temp Written Blocks": 0
        }
      ]
    },
    "Planning": {
      "Shared Hit Blocks": 84,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning Time": 0.121,
    "Triggers": [
    ],
    "Execution Time": 11.309
  }
]`;

/** EXPLAIN (ANALYZE, FORMAT JSON) SELECT id FROM orders WHERE id = 7; which goes by the key's index. */
export const indexPlan = `[
  {
    "Plan": {
      "Node Type": "Index Only Scan",
      "Parallel Aware": false,
      "Async Capable": false,
      "Scan Direction": "Forward",
      "Index Name": "orders_pkey",
      "Relation Name": "orders",
      "Alias": "orders",
      "Startup Cost": 0.29,
      "Total Cost": 8.31,
      "Plan Rows": 1,
      "Plan Width": 8,
      "Actual Startup Time": 0.011,
      "Actual Total Time": 0.011,
      "Actual Rows": 1.00,
      "Actual Loops": 1,
      "Disabled": false,
      "Index Cond": "(id = 7)",
      "Rows Removed by Index Recheck": 0,
      "Heap Fetches": 1,
      "Index Searches": 1,
      "Shared Hit Blocks": 6,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning": {
      "Shared Hit Blocks": 61,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning Time": 0.120,
    "Triggers": [
    ],
    "Execution Time": 0.028
  }
]`;
