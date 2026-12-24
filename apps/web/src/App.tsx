import { Route, Switch } from "wouter";
import { Page, PageMessage } from "./components/Page.tsx";
import { SessionListPage } from "./components/SessionListPage.tsx";
import { SessionPage } from "./components/SessionPage.tsx";
import { MockDataContext, useMockData } from "./mock-data.ts";
import { SESSION_LIST_ROUTE, SESSION_ROUTE, sessionIdFromRoute } from "./routes.ts";

export function App() {
  return (
    <MockDataContext value={useMockData()}>
      <Switch>
        <Route path={SESSION_LIST_ROUTE}>
          <SessionListPage />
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
    </MockDataContext>
  );
}
