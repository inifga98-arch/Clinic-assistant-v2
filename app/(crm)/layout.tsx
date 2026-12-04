// Shell for every CRM page: light, readable, mobile first (the app has no dark CRM theme yet).
export default function CrmLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-neutral-50 font-sans text-neutral-900 [color-scheme:light]">{children}</div>;
}
