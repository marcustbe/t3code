import { createFileRoute } from "@tanstack/react-router";

import { DocPage } from "../components/docs/DocPage";

function DocRoute() {
  const { docId } = Route.useParams();
  return <DocPage docId={docId} />;
}

export const Route = createFileRoute("/_chat/docs/$docId")({
  component: DocRoute,
});
