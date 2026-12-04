<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep the reusable app logo in `src/components/Logo.tsx` backed by the supplied Focora symbol asset, with its favicon derived from that same symbol for brand consistency.
- Keep planner allocation deterministic in a pure helper so deadlines, exam urgency, breaks, and overflow are testable without UI state.
- Treat group-focus RPCs and their database timestamps as authoritative; clients may join only through membership-checked functions so every participant shares one clock.
