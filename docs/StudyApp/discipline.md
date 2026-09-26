```mermaid
classDiagram
    direction TB

    class Disciplina {
        <<Aggregate Root>>
        -DisciplinaId id
        -String nome
        -Integer ordem
        -EstadoCicloVida cicloVida
        -DateTime ultimaAtualizacao
        +criar(String nome, Integer ordem) Disciplina
        +renomear(String novoNome)
        +alterarOrdem(Integer novaOrdem)
        +moverParaLixeira()
        +restaurarDaLixeira()
        +marcarComoExcluidoDefinitivamente()
    }

    class Assunto {
        <<Aggregate Root>>
        -AssuntoId id
        -DisciplinaId disciplinaId
        -String nome
        -Integer ordem
        -EstadoCicloVida cicloVida
        -DateTime ultimaAtualizacao
        -List~Subassunto~ subassuntos
        +criar(DisciplinaId disciplinaId, String nome, Integer ordem) Assunto
        +renomear(String novoNome)
        +adicionarSubassunto(String nome)
        +removerSubassunto(SubassuntoId subassuntoId)
        +alterarOrdem(Integer novaOrdem)
        +moverParaLixeira()
        +restaurarDaLixeira()
    }

    class Subassunto {
        <<Entity>>
        -SubassuntoId id
        -String nome
        -Integer ordem
        +renomear(String novoNome)
        +alterarOrdem(Integer novaOrdem)
    }

    class DisciplinaId {
        <<Value Object>>
        -UUID valor
    }

    class AssuntoId {
        <<Value Object>>
        -UUID valor
    }

    class SubassuntoId {
        <<Value Object>>
        -UUID valor
    }

    class EstadoCicloVida {
        <<enumeration>>
        ATIVO
        NA_LIXEIRA
        TOMBSTONE_EXCLUSAO
    }

    class DomainEvent {
        <<interface>>
    }

    class ElementoMovidoParaLixeiraEvent {
        <<Event>>
        +UUID elementoId
        +String tipo
        +DateTime timestamp
    }

    class Questao {
        <<Aggregate Root>>
    }

    Disciplina *-- DisciplinaId
    Disciplina *-- EstadoCicloVida

    Assunto *-- AssuntoId
    Assunto *-- EstadoCicloVida
    Assunto *-- "0..*" Subassunto
    Subassunto *-- SubassuntoId

    Disciplina "1" *-- "*" Assunto
    Assunto --> DisciplinaId

    Disciplina ..> ElementoMovidoParaLixeiraEvent
    Assunto ..> ElementoMovidoParaLixeiraEvent
    DomainEvent <|.. ElementoMovidoParaLixeiraEvent

    Disciplina "*" --> "*" Questao
    Assunto "*" --> "*" Questao
    Subassunto "*" --> "*" Questao
```

