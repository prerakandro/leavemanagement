export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {

  console.error("ERROR: Leave Management System - Root Layout Loaded");

  return (
    <html lang="en">
      <body className={`${inter.variable} font-sans`}>
        <Toaster richColors position="top-right" />
        {children}
      </body>
    </html>
  );
}
