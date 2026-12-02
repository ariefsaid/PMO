import React from 'react';
import { SectionName } from '@/src/components/admin/SectionName';
import { AgentCostMetrics } from '@/src/components/admin/AgentCostMetrics';
import { useUsage, useAgentRunStats } from '@/src/hooks/useUsage';
import { AdministrationUsage } from '../../AdministrationUsage';
import type { PanelProps } from './types';

/** Administration › Usage (Operator only). Its own chunk (#3243). */
export default function UsagePanel({ label }: PanelProps) {
  const usageQuery = useUsage();
  const runStatsQuery = useAgentRunStats();

  return (
    <div data-testid="administration-panel-usage" className="min-w-0">
      <SectionName name={label('usage')} />
      {(usageQuery.isPending || runStatsQuery.isPending || usageQuery.isError || runStatsQuery.isError || (usageQuery.data?.length ?? 0) > 0 || (runStatsQuery.data?.length ?? 0) > 0) && <div className="mb-4">
        <AgentCostMetrics
          summaryRows={usageQuery.data ?? []}
          runStatsRows={runStatsQuery.data ?? []}
          isPending={usageQuery.isPending || runStatsQuery.isPending}
          isError={usageQuery.isError || runStatsQuery.isError}
          onRetry={() => {
            void usageQuery.refetch();
            void runStatsQuery.refetch();
          }}
        />
      </div>}
      <AdministrationUsage
        rows={usageQuery.data ?? []}
        isPending={usageQuery.isPending}
        isError={usageQuery.isError}
        onRetry={() => void usageQuery.refetch()}
      />
    </div>
  );
}
