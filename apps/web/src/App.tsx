import { Route, Switch } from "wouter";
import { MockDataContext, useMockData } from "./mock-data.ts";
import { Page, PageMessage } from "./Page.tsx";
import { SESSION_LIST_ROUTE, SESSION_ROUTE, sessionIdFromRoute } from "./routes.ts";
import { SessionListPage } from "./SessionListPage.tsx";
import { SessionPage } from "./SessionPage.tsx";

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
            <PageMessage>There is no page at this address</PageMessage>
          </Page>
        </Route>
      </Switch>
    </MockDataContext>
  );
}
