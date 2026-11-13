import { Toaster as Sonner, type ToasterProps } from "sonner"
import { useTema } from "@/lib/tema"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

// RenVia: o tema vem de lib/tema.ts (o useTheme do next-themes, do componente original, saiu).
const Toaster = ({ ...props }: ToasterProps) => {
  const { tema } = useTema()
  return (
    <Sonner
      theme={tema === 'escuro' ? 'dark' : 'light'}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-online" />,
        info: <InfoIcon className="size-4 text-marca-suave" />,
        warning: <TriangleAlertIcon className="size-4 text-barra-atencao" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast font-sans",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
