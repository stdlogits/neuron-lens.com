#!/usr/bin/env node
// Draws the icons made from the mark (public/favicon.svg) into public/: favicon.ico, apple-touch-icon.png and the
// manifest's icons; and those of Daughter's page from its blossom (public/daughter.svg). Run this when either changes. The
// social card (public/card.webp) is a picture kept as it is (AGENTS.md), so this leaves it alone.
//
//   node scripts/site/render.mjs

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = resolve(fileURLToPath(import.meta.url), "../../..");
const at = (path) => resolve(root, path);

/** An .ico holding PNGs, one entry per size. */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((png) => png.data)]);
}

const browser = await chromium.launch();
try {
  // The mark in light colours: as drawn (rounded, on transparency) or full bleed, where a platform
  // rounds or masks it itself (iOS, Android's maskable icons).
  const mark = await readFile(at("public/favicon.svg"), "utf8");
  const icon = await browser.newPage({ colorScheme: "light" });
  async function draw(size, bleed) {
    await icon.setViewportSize({ width: size, height: size });
    await icon.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${mark}`);
    if (bleed) await icon.evaluate(() => document.querySelector(".tile").setAttribute("rx", "0"));
    return icon.screenshot({ type: "png", omitBackground: true });
  }
  await writeFile(at("public/apple-touch-icon.png"), await draw(180, true));
  await writeFile(at("public/icon-192.png"), await draw(192, false));
  await writeFile(at("public/icon-512.png"), await draw(512, false));
  await writeFile(at("public/icon-maskable-512.png"), await draw(512, true));
  const small = [];
  for (const size of [16, 32, 48]) small.push({ size, data: await draw(size, false) });
  await writeFile(at("public/favicon.ico"), ico(small));

  // Daughter's: the blossom as it is, and on its page's paper for a home screen.
  const blossom = await readFile(at("public/daughter.svg"), "utf8");
  async function bloom(size, paper) {
    await icon.setViewportSize({ width: size, height: size });
    await icon.setContent(`<style>*{margin:0}body{background:${paper ?? "none"}}svg{display:block;box-sizing:border-box;width:${size}px;height:${size}px;padding:${paper ? size * 0.12 : 0}px}</style>${blossom}`);
    return icon.screenshot({ type: "png", omitBackground: true });
  }
  await writeFile(at("public/daughter.png"), await bloom(64));
  await writeFile(at("public/daughter-touch.png"), await bloom(180, "#f8f6f0"));
} finally {
  await browser.close();
}
