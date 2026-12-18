import { sleep } from "k6";
import { configFor, optionsFor } from "./config.js";
import { body, request, transactions } from "./metrics.js";

export function catalog(profile) {
  return {
    options: optionsFor(profile),
    setup: () => configFor(profile),
    run(config) {
      if (profile === "rate-limit") {
        request("GET", config, "/api/products?limit=4", "/api/products");
        return;
      }

      const home = request("GET", config, "/", "/");
      const homeApi = request("GET", config, "/api/storefront/home", "/api/storefront/home");
      const listingPage = request("GET", config, "/products", "/products");
      const search = encodeURIComponent(__ENV.SEARCH_TERM || "nike");
      const list = request("GET", config, "/api/products?limit=12&sort=newest", "/api/products");
      const searchApi = request("GET", config, "/api/products?q=" + search + "&limit=12", "/api/products search");
      const suggestions = request("GET", config, "/api/products/suggestions?q=" + search, "/api/products/suggestions");
      const products = body(list)?.products;
      transactions.add(home.status === 200 && homeApi.status === 200 && body(homeApi) !== null, { transaction: "homepage" });
      transactions.add(listingPage.status === 200 && list.status === 200 && Array.isArray(products), { transaction: "listing" });
      transactions.add(searchApi.status === 200 && Array.isArray(body(searchApi)?.products) &&
        suggestions.status === 200 && Array.isArray(body(suggestions)?.suggestions), { transaction: "search" });

      const slug = config.slug || products?.[0]?.slug;
      if (slug) {
        const path = encodeURIComponent(slug);
        const detail = request("GET", config, "/products/" + path, "/products/:slug");
        const detailApi = request("GET", config, "/api/storefront/products/" + path, "/api/storefront/products/:slug");
        transactions.add(detail.status === 200 && detailApi.status === 200 && body(detailApi)?.product?.slug === slug,
          { transaction: "detail" });
      } else {
        transactions.add(false, { transaction: "detail" });
      }
      sleep(1);
    },
  };
}
