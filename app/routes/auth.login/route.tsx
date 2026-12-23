import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";

import { login } from "../../shopify.server";
import { loginErrorMessage } from "./error.server";
import styles from "../_index/styles.module.css";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const errors = loginErrorMessage(await login(request));

  return { errors };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const errors = loginErrorMessage(await login(request));

  return {
    errors,
  };
};

export default function Auth() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const { errors } = actionData || loaderData;

  // This form is hosted outside Shopify Admin; loading App Bridge here would
  // be incorrect with SDK 4.x. Native form controls also work without JS.
  return (
    <main className={styles.page}>
      <section className={styles.section}>
        <h1>Log in</h1>
        <Form method="post" className={styles.form}>
          <label className={styles.srOnly} htmlFor="shop-domain">Shop domain</label>
          <input id="shop-domain" name="shop" placeholder="example.myshopify.com"
            autoComplete="url" aria-invalid={Boolean(errors.shop)}
            aria-describedby="shop-help" />
          <button type="submit">Log in</button>
        </Form>
        <p id="shop-help" role={errors.shop ? "alert" : undefined} className={styles.formHelp}>
          {errors.shop || "Example: example.myshopify.com"}
        </p>
      </section>
    </main>
  );
}
