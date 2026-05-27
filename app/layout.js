import './globals.css';

export const metadata = {
  title: 'Roguelite Arena',
  description: 'A simple 2D roguelite built with Next.js',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
