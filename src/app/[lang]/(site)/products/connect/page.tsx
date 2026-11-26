import { ConnectPage } from "@/site/products/connect-page";
import { ProductPage, productMetadata } from "@/site/products/product-page";

/** coere.ai/products/connect, in its own route so it ships only its own art (product-page.tsx). */
export const generateMetadata = () => productMetadata("connect");

export default function Page() {
  return (
    <ProductPage slug="connect">
      <ConnectPage />
    </ProductPage>
  );
}
