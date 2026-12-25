import { Loader2 } from "lucide-react";

export default function CatalogLoading() {
  return (
    <div className="mx-auto max-w-7xl px-6 py-8 sm:px-8 lg:px-10">
      <div
        className="flex items-center gap-3 rounded-md border bg-background p-6"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="h-5 w-5 flex-none animate-spin text-primary" />
        <div>
          <div className="font-semibold">正在加载 Catalog</div>
          <p className="mt-1 text-sm text-muted-foreground">
            正在从 /api/recipes 和 /api/tools 读取 Recipe 与 Tool 定义...
          </p>
        </div>
      </div>
    </div>
  );
}
