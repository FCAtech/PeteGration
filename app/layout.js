import "./globals.css";
import { APP_VERSION, COPYRIGHT, PRODUCT_NAME } from "../lib/product.js";

export const metadata = {
  title: PRODUCT_NAME,
  description: `${PRODUCT_NAME} mailbox and OneDrive migration console`,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <header className="topbar">
            <a className="brand" href="/">
              {PRODUCT_NAME}
              <small>Version {APP_VERSION}</small>
            </a>
            <span>{COPYRIGHT}</span>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
