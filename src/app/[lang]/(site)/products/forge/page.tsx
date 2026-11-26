import { ForgePage } from "@/site/products/forge-page";
import { ProductPage, productMetadata } from "@/site/products/product-page";

/** coere.ai/products/forge, in its own route so it ships only its own art (product-page.tsx). */
export const generateMetadata = () => productMetadata("forge");

export default function Page() {
  return (
    <ProductPage slug="forge">
      <ForgePage />
    </ProductPage>
  );
}
