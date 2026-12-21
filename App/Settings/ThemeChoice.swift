/// One row of Settings' Theme (M24.371): one of Margin's themes, or one of the folder's by name.
enum ThemeChoice: Hashable, Sendable {
    case builtIn(Theme)
    case own(String)

    var title: String {
        switch self {
        case .builtIn(let theme): theme.title
        case .own(let name): name
        }
    }
}
