import "./globals.css";

export const metadata = {
  title: "PeteGration",
  description: "PeteGration mailbox and OneDrive migration console",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
