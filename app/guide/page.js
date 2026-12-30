import { readFile } from "node:fs/promises";
import { COPYRIGHT, PRODUCT_NAME } from "../../lib/product.js";

function renderGuide(markdown) {
  const lines = markdown.split("\n");
  const blocks = [];
  let list = [];
  const flushList = () => {
    if (!list.length) return;
    blocks.push(<ul key={`list-${blocks.length}`}>{list}</ul>);
    list = [];
  };
  for (const line of lines) {
    if (line.startsWith("- ")) {
      list.push(<li key={`${blocks.length}-${list.length}`}>{line.slice(2)}</li>);
      continue;
    }
    flushList();
    if (!line.trim()) continue;
    if (line.startsWith("# ")) blocks.push(<h1 key={blocks.length}>{line.slice(2)}</h1>);
    else if (line.startsWith("## ")) {
      const title = line.slice(3);
      const id = title === "Connections" ? "connections" : undefined;
      blocks.push(<h2 key={blocks.length} id={id}>{title}</h2>);
    } else if (line.startsWith("### ")) {
      const title = line.slice(4);
      const id = title === "Microsoft 365 app setup" ? "microsoft-365-app-setup" : undefined;
      blocks.push(<h3 key={blocks.length} id={id}>{title}</h3>);
    } else if (line.startsWith("<a ")) {
      continue;
    } else {
      blocks.push(<p key={blocks.length}>{line}</p>);
    }
  }
  flushList();
  return blocks;
}

export const metadata = {
  title: `${PRODUCT_NAME} operator guide`,
};

export default async function GuidePage() {
  const markdown = await readFile("docs/operator-guide.md", "utf8");
  return (
    <main>
      <p><a href="/">Customers</a></p>
      <article className="card guide">{renderGuide(markdown)}</article>
      <p className="footer-note">{COPYRIGHT}</p>
    </main>
  );
}
