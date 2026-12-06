# Specs

Every feature lives in `specs/<domain>/<feature>/` with `spec.md`,
`plan.md` and `tasks.md`. Rules: [`../CLAUDE.md`](../CLAUDE.md).

| Domain      | Feature                                                  | Spec                            | Plan                                              | Tasks                                                                      | Updated    |
| ----------- | -------------------------------------------------------- | ------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------- | ---------- |
| search      | [typeahead-results](search/typeahead-results/spec.md)    | Implemented                     | [Implemented](search/typeahead-results/plan.md)   | [Done](search/typeahead-results/tasks.md)                                  | 2026-12-06 |
| search      | [query-history](search/query-history/spec.md)            | Implemented                     | [Implemented](search/query-history/plan.md)       | [Done](search/query-history/tasks.md)                                      | 2026-12-03 |
| annotations | [polygon-editor](annotations/polygon-editor/spec.md)     | Implemented                     | [Implemented](annotations/polygon-editor/plan.md) | [Done](annotations/polygon-editor/tasks.md)                                | 2026-12-04 |
| annotations | [annotated-images](annotations/annotated-images/spec.md) | Draft                           | —                                                 | —                                                                          | 2026-12-06 |
| auth        | [accounts](auth/accounts/spec.md)                        | Implemented                     | [Implemented](auth/accounts/plan.md)              | [Done](auth/accounts/tasks.md)                                             | 2026-12-06 |
| sync        | [user-data](sync/user-data/spec.md)                      | Implemented                     | [Implemented](sync/user-data/plan.md)             | [Done](sync/user-data/tasks.md)                                            | 2026-12-05 |
| platform    | [pwa](platform/pwa/spec.md)                              | Approved                        | [Approved](platform/pwa/plan.md)                  | [Open](platform/pwa/tasks.md)                                              | 2026-12-05 |
| platform    | [prerender](platform/prerender/spec.md)                  | Approved (FR-019 waits for pwa) | [Implemented](platform/prerender/plan.md)         | [In progress](platform/prerender/tasks.md) (only FR-019, SC-009, US5 open) | 2026-12-06 |

<!-- Row example:
| recipe | [list](recipe/list/spec.md) | Approved | Draft | Open | 2026-12-03 |
-->
