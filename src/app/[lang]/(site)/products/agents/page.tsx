import { AgentsPage } from "@/site/products/agents-page";
import { ProductPage, productMetadata } from "@/site/products/product-page";

/** coere.ai/products/agents, in its own route so it ships only its own art (product-page.tsx). */
export const generateMetadata = () => productMetadata("agents");

export default function Page() {
  return (
    <ProductPage slug="agents">
      <AgentsPage />
    </ProductPage>
  );
}
