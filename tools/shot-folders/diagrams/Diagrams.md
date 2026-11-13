# Diagrams

A flowchart.

```mermaid
flowchart TD
    A[Start] --> B{Ready?}
    B -->|Yes| C[Ship it]
    B -->|No| D[Fix it]
    D --> B
```

A sequence.

```mermaid
sequenceDiagram
    participant A as Client
    participant B as Server
    A->>B: Request
    B-->>A: Response
```

A state machine.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Running: start
    Running --> Idle: stop
    Running --> [*]
```

Entities.

```mermaid
erDiagram
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER {
        int id PK
        string name
    }
    ORDER {
        int id PK
        int customer_id FK
    }
```
