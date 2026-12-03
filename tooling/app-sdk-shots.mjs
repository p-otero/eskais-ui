import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { withShowcase } from "./showcase-browser.mjs";

/* oxlint-disable no-await-in-loop -- one page takes the screenshots one after another */
const out = process.argv[2] ?? "app-sdk-shots";
mkdirSync(out, { recursive: true });

const csv = join(out, "clientes.csv");
writeFileSync(
  csv,
  [
    "Nombre,E-mail,País,Estado",
    "Atlas Mobiliario S.L.,hola@atlas.example,34,active",
    "Bravo Interiores,sin-arroba,33,active",
    "Cielo Diseño,cielo@cielo.example,351,blocked",
  ].join("\n"),
);

let origin;

async function open(page, hash, width, scheme) {
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
  await page.emulateMedia({ colorScheme: scheme });
  origin ??= new URL(page.url()).origin;
  await page.goto(`${origin}/?demo=backoffice`);
  await page.evaluate(() => localStorage.clear());
  await page.goto("about:blank");
  await page.goto(`${origin}/?demo=backoffice${hash}`);
  await page.evaluate(
    (dark) => document.documentElement.classList.toggle("dark", dark),
    scheme === "dark",
  );
}

async function settle(page) {
  await page.waitForTimeout(700);
}

const shots = [
  [
    "orders-list",
    async (page) => {
      await page.getByText(/^PO-/u).first().waitFor();
      await page.waitForTimeout(1200);
    },
    "#/orders",
  ],
  [
    "order-detail",
    async (page) => {
      await page.getByRole("tab", { name: "Líneas" }).waitFor();
      await page.getByRole("tab", { name: "Líneas" }).click();
      await page
        .getByRole("table", { name: "Líneas" })
        .getByRole("row")
        .nth(1)
        .waitFor();
      await settle(page);
    },
    "#/orders/7",
  ],
  [
    "order-form",
    async (page) => {
      await page.getByRole("group", { name: "Líneas" }).waitFor();
      await settle(page);
    },
    "#/orders/7/edit",
  ],
  [
    "customer-orders-tab",
    async (page) => {
      await page
        .getByRole("table", { name: "Pedidos" })
        .getByRole("row")
        .nth(1)
        .waitFor();
      await settle(page);
    },
    "#/customers/3/orders",
  ],
  [
    "saved-views",
    async (page) => {
      await page.waitForTimeout(1500);
      const views = page.getByRole("combobox", { name: "Vistas de clientes" });
      if ((await views.count()) === 0) return;
      if (
        (await page.getByRole("button", { name: "Guardar vista" }).count()) ===
        0
      ) {
        // Spec: the card list on a phone picks views but doesn't save them, so the view comes from this browser's store.
        await page.evaluate(() =>
          localStorage.setItem(
            "app-sdk:views:customers",
            JSON.stringify([
              {
                id: "customers-es",
                label: "Bloqueados ES",
                resource: "customers",
                state: { filter: { status: "blocked", countryId: 34 } },
              },
            ]),
          ),
        );
        await page.reload();
        await page.waitForTimeout(1500);
        await views.click();
        await settle(page);
        return;
      }
      await page.getByRole("button", { name: "Guardar vista" }).click();
      await page
        .getByRole("textbox", { name: /Nombre de la vista/u })
        .fill("Bloqueados ES");
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Guardar" })
        .click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
      await page.getByRole("searchbox").first().fill("a");
      await page.getByText("Modificada").waitFor();
      await views.click();
      await settle(page);
    },
    "#/customers?status=blocked&countryId=34",
  ],
  [
    "importer-preview",
    async (page) => {
      await page.getByRole("button", { name: "Importar CSV" }).click();
      const dialog = page.getByRole("dialog", { name: "Importar clientes" });
      await dialog.locator('input[type="file"]').setInputFiles(csv);
      await dialog.getByRole("button", { name: "Siguiente" }).click();
      await dialog.getByText(/filas? listas?/u).waitFor();
      await settle(page);
    },
    "#/",
  ],
  [
    "command-palette",
    async (page) => {
      await page.waitForTimeout(1200);
      await page.keyboard.press("Control+k");
      await page.getByRole("dialog").waitFor();
      await settle(page);
    },
    "#/orders",
  ],
];

await withShowcase(
  async (page) => {
    for (const scheme of ["light", "dark"]) {
      for (const width of [1280, 390]) {
        for (const [name, prepare, hash] of shots) {
          await open(page, hash, width, scheme);
          await prepare(page);
          await page.evaluate((dark) => {
            const root = document.documentElement;
            root.classList.toggle("dark", dark);
            root.classList.toggle("light", !dark);
            root.dataset.colorScheme = dark ? "dark" : "light";
          }, scheme === "dark");
          await page.waitForTimeout(300);
          await page.screenshot({
            path: join(out, `${name}-${String(width)}-${scheme}.png`),
            fullPage: width < 600,
          });
          console.log(`ok   ${name} ${String(width)} ${scheme}`);
        }
      }
    }
  },
  { deviceScaleFactor: 1 },
);
