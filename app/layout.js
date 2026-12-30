import "./globals.css";
import { COPYRIGHT, PRODUCT_NAME } from "../lib/product.js";
import AppChrome from "./app-chrome.js";

export const metadata = {
  title: PRODUCT_NAME,
  description: `${PRODUCT_NAME} mailbox and OneDrive migration console`,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <AppChrome>{children}</AppChrome>
        <span hidden>{COPYRIGHT}</span>
      </body>
    </html>
  );
}
