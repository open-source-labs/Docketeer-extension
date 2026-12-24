# 0008. Keep React and load UI work when the interaction needs it

Docketeer uses React for both the application and UI tests. Each route loads its own code. Opening scan history starts the data request and loads the view in parallel.

Large results render in groups of 100 to keep the table responsive. In-app search covers all rows, while browser Find sees only displayed rows. **Save scan** saves the entire batch. [Page readiness](../Modernization.md#page-readiness)
