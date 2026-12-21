'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface EmploymentTypeDatum {
  name: string;
  count: number;
}

export function EmploymentTypeChart({ data }: { data: EmploymentTypeDatum[] }) {
  return (
    <div
      className="h-64 w-full"
      role="img"
      aria-label={`Bar chart of active employees by employment type: ${data.map((c) => `${c.name} ${c.count}`).join(', ')}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: -16, right: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="name" tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
          <YAxis allowDecimals={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
          <Tooltip
            contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--foreground)' }}
            cursor={{ fill: 'var(--muted)' }}
          />
          <Bar dataKey="count" name="Employees" fill="var(--primary)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
