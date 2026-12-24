# 0007. Use native dialogs and remove Material UI and Emotion

Docketeer uses a shared React component built on the browser’s `<dialog>` element. Container creation, scan results and removal confirmations share the same keyboard and focus behavior. Notifications remain non-modal.

Native dialogs remove the need for Material UI and Emotion. Docketeer supplies the styling and manages initial focus and focus return when the dialog closes.
