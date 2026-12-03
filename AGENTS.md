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

- Keep all visual styling centralized around the "Midnight Jewel" semantic tokens (#101114 background, #191A20 cards, #8B7BB8 lavender accent, Manrope body + DM Serif Display headlines + Space Grotesk numbers) so feature screens remain visually consistent; green/red only for money received/spent, gold only for selective emphasis.
- Keep the authenticated dashboard as two swipeable pages: the existing home content and the existing Financial Statements panel, sharing the same transaction data and calculations.
- Keep shared theme controls in one component so saved appearance changes stay consistent across onboarding, authentication, and the authenticated app.
