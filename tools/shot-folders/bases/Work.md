# Work

```base
filters:
  and:
    - file.hasTag("work")
views:
  - type: table
    name: Open work
    order: [file.name, status, priority, due]
```
