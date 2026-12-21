# Board

```base
filters:
  and:
    - file.hasTag("work")
views:
  - type: board
    name: By status
    groupBy:
      property: status
    order: [file.name, priority, due]
```
