/** Bieu do tron co cau thu hoac chi theo danh muc (trang Bao cao); khong co du lieu thi hien EmptyState. */

import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/common/EmptyState";
import { formatCurrency } from "@/lib/utils";
import type { RangeReport } from "@/types";

type CategorySlice = RangeReport["byCategory"][number];

interface Props {
  title: string;
  emptyTitle: string;
  data: CategorySlice[];
  /** Mau khi danh muc khong co mau rieng */
  fallbackColor: string;
}

/** Bieu do tron co cau thu / chi theo danh muc */
export function CategoryPieCard({ title, emptyTitle, data, fallbackColor }: Props) {
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <EmptyState title={emptyTitle} />
        ) : (
          <div className="mx-auto h-[280px] w-full max-w-[360px] min-w-0 overflow-hidden">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
                <Pie
                  data={data}
                  dataKey="total"
                  // Giao dich chua phan loai (category null) gom vao "Khac"
                  nameKey={(d: CategorySlice) => d.category?.name || "Khác"}
                  cx="50%"
                  cy="46%"
                  outerRadius="66%"
                  innerRadius="38%"
                >
                  {data.map((c, i) => (
                    <Cell key={i} fill={c.category?.color || fallbackColor} />
                  ))}
                </Pie>
                <Tooltip formatter={(v: number) => formatCurrency(v)} />
                <Legend iconSize={10} align="center" verticalAlign="bottom" wrapperStyle={{ fontSize: 12, left: 0, right: 0 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
