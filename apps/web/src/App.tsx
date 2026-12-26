import { Route, Switch } from "wouter";
import { DropArea } from "./components/DropArea.tsx";
import { ExamplePage } from "./components/ExamplePage.tsx";
import { Page, PageMessage } from "./components/Page.tsx";
import { SessionListPage } from "./components/SessionListPage.tsx";
import { SessionPage } from "./components/SessionPage.tsx";
import { MockDataContext } from "./mock-data.ts";
import { useFileOpening } from "./opened-files.ts";
import { EXAMPLE_ROUTE, SESSION_LIST_ROUTE, SESSION_ROUTE, sessionIdFromRoute } from "./routes.ts";

export function App({ mockData = false }: { mockData?: boolean }) {
  // Opening files replaces the invented sessions.
  const { hasFiles } = useFileOpening();
  return (
    <MockDataContext value={mockData && !hasFiles}>
      <Switch>
        <Route path={SESSION_LIST_ROUTE}>
          <SessionListPage />
        </Route>
        <Route path={EXAMPLE_ROUTE}>
          <ExamplePage />
        </Route>
        <Route path={SESSION_ROUTE}>
          {({ sessionId }) => (
            <SessionPage key={sessionId} sessionId={sessionIdFromRoute(sessionId)} />
          )}
        </Route>
        <Route>
          <Page title="Not found">
            <PageMessage title="There is no page at this address" />
          </Page>
        </Route>
      </Switch>
      <DropArea />
    </MockDataContext>
  );
}
