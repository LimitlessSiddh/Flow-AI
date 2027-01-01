import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/flow.css";
import "./styles/app.css";
import "./styles/page-head.css";
import "./styles/search.css";
import "./styles/starred.css";
import "./styles/play-dialog.css";
import "./styles/book.css";
import "./styles/scorecard.css";
import "./styles/research.css";
import "./styles/climb.css";
import "./styles/filters.css";
import "./mobile/phone.css";
import "./mobile/pages/board.css";
import "./mobile/pages/play.css";
import "./mobile/pages/starred.css";
import "./mobile/pages/record.css";
import "./mobile/pages/scorecard.css";

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
