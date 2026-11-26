import { SolutionsPage } from "@/site/products/solutions-page";
import { ProductPage, productMetadata } from "@/site/products/product-page";

/** coere.ai/products/solutions, in its own route so it ships only its own art (product-page.tsx). */
export const generateMetadata = () => productMetadata("solutions");

export default function Page() {
  return (
    <ProductPage slug="solutions">
      <SolutionsPage />
    </ProductPage>
  );
}
