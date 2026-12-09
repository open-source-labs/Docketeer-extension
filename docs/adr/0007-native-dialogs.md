# 0007. Use native dialogs and remove Material UI and Emotion

**Accepted · retrospective · 2026-12-05**

Keeping Material UI and its Emotion styling dependencies provided shared modal behavior. Docketeer can meet its dialog needs with the browser’s native `<dialog>` element and a shared React component. Create container, metric filters, network management, scan results, history, and destructive confirmations use that component. Toasts remain non-modal and dismissible.

At the removal revision, a clean UI production install fell from 104 package locations to 25. Cold Containers JavaScript shrank by 35,930 bytes gzipped, while Images saved 42 bytes. Docketeer owns the dialog styling and must verify keyboard focus, Escape dismissal, and focus return when changing the component. At that revision, standalone Chrome passed 36 Lighthouse accessibility checks and axe reported no WCAG A/AA violations in 32 open-dialog cases. [Dependency measurements and verification scope](../Modernization.md#native-dialogs-and-ui-dependencies)
