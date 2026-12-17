const STATUS = Object.freeze({
  verified: 'verified',
  failed: 'failed',
  untested: 'untested',
  excepted: 'excepted',
});

const UNKNOWN_MARKERS = new Set(['', 'unknown', 'tbd', 'unresolved', 'not recorded']);

const REQUIRED_SURFACE_FIELDS = ['purpose', 'entryPoint', 'requirement', 'owner', 'revision'];

function isUnknown(value) {
  return value == null || (typeof value === 'string' && UNKNOWN_MARKERS.has(value.trim().toLowerCase()));
}

function unknownSurfaceFields(surface, consumer) {
  const fields = REQUIRED_SURFACE_FIELDS.filter((field) => isUnknown(surface[field]));
  const roles = consumer.roles ?? surface.roles;
  if (!Array.isArray(roles) || roles.length === 0 || roles.some(isUnknown)) fields.push('roles');
  return fields;
}

function evidenceResult(status, reason) {
  return { status, reason };
}

function exceptionResult(exception, surface, role, consumer) {
  if (!exception) return null;
  const isCurrent = exception.revision === surface.revision;
  const isExplicit = exception.accepted === true && !isUnknown(exception.owner) && !isUnknown(exception.approvedBy)
    && !isUnknown(exception.reason) && !isUnknown(exception.decisionRef);
  if (!isCurrent || !isExplicit) return null;
  if (exception.surfaceId !== surface.id || exception.role !== role || exception.consumerId !== consumer.id) return null;
  return { status: STATUS.excepted, reason: 'owner_accepted_exception', exception };
}

/**
 * Classify one saved result at the consumer surface. Evidence is tied to a build, role,
 * surface, consumer and revision; it cannot verify another context by implication.
 */
export function classifyEvidence({ build, surface, role, consumer, evidence }) {
  if (!evidence) return evidenceResult(STATUS.untested, 'missing_evidence');
  if (evidence.role !== role) return evidenceResult(STATUS.untested, 'wrong_role');
  if (evidence.build !== build) return evidenceResult(STATUS.untested, 'obsolete_build');
  if (evidence.revision !== (consumer.revision ?? surface.revision)) return evidenceResult(STATUS.untested, 'obsolete_revision');
  if (evidence.surfaceId !== surface.id || evidence.consumerId !== consumer.id) {
    return evidenceResult(STATUS.untested, 'wrong_surface');
  }
  if (isUnknown(evidence.file)) return evidenceResult(STATUS.untested, 'missing_file');
  if (!Array.isArray(evidence.checksRun) || evidence.checksRun.length === 0) {
    return evidenceResult(STATUS.untested, 'missing_checks');
  }
  if (!Array.isArray(evidence.observedResults) || evidence.observedResults.length === 0) {
    return evidenceResult(STATUS.untested, 'missing_results');
  }
  if (consumer.sharedProofId && evidence.sharedProofId !== consumer.sharedProofId) {
    return evidenceResult(STATUS.untested, 'missing_shared_proof');
  }
  if (evidence.result === 'failed') return evidenceResult(STATUS.failed, 'observed_failure');
  if (consumer.sharedProofId && evidence.consumerContextResult !== 'passed') {
    return evidenceResult(
      evidence.consumerContextResult === 'failed' ? STATUS.failed : STATUS.untested,
      evidence.consumerContextResult === 'failed' ? 'consumer_context_failed' : 'missing_consumer_context',
    );
  }
  if (evidence.result !== 'passed') return evidenceResult(STATUS.untested, 'missing_result_status');
  return evidenceResult(STATUS.verified, null);
}

function matchingEvidence(evidenceRows, surface, role, consumer) {
  const candidates = evidenceRows.filter((row) => row.surfaceId === surface.id && row.consumerId === consumer.id);
  return candidates.find((row) => row.role === role) ?? candidates[0] ?? null;
}

function matchingException(exceptions, surface, role, consumer) {
  return exceptions.find((row) => row.surfaceId === surface.id && row.role === role && row.consumerId === consumer.id) ?? null;
}

function getOpenSurfaceIds(entries, surfaces) {
  const byId = new Map(surfaces.map((surface) => [surface.id, surface]));
  const open = new Set();
  for (const entry of entries) {
    if (entry.status !== STATUS.failed && entry.status !== STATUS.untested) continue;
    let currentId = entry.surfaceId;
    while (currentId && !open.has(currentId)) {
      open.add(currentId);
      currentId = byId.get(currentId)?.parentId ?? null;
    }
  }
  return [...open].sort();
}

function countsFor(entries) {
  const counts = { eligible: entries.length, verified: 0, failed: 0, untested: 0, excepted: 0 };
  for (const entry of entries) counts[entry.status] += 1;
  return counts;
}

function classifyRoute(route, surfacesById) {
  if (route.kind === 'redirect') return { ...route, classification: 'redirect', countedSurfaceId: null };
  if (route.kind === 'alias') {
    const exists = surfacesById.has(route.surfaceId);
    return { ...route, classification: exists ? 'alias' : 'unresolved_alias', countedSurfaceId: exists ? route.surfaceId : null };
  }
  if (!surfacesById.has(route.surfaceId)) {
    return { ...route, classification: 'unresolved_route', countedSurfaceId: null };
  }
  return {
    ...route,
    classification: route.sharedComponentId ? 'shared_page' : 'page',
    countedSurfaceId: route.surfaceId,
  };
}

/**
 * Create a deduplicated coverage ledger. Routes describe addresses; surfaces describe
 * user-visible work. Aliases therefore point to a surface instead of creating new entries.
 */
export function buildCoverageReport({ build, roles = [], routes = [], surfaces = [], evidence = [], exceptions = [] }) {
  const surfacesById = new Map(surfaces.map((surface) => [surface.id, surface]));
  const routeAudit = routes.map((route) => classifyRoute(route, surfacesById));
  const entries = [];

  for (const surface of surfaces) {
    const consumers = Array.isArray(surface.consumers) && surface.consumers.length > 0
      ? surface.consumers
      : [{ id: surface.id, route: surface.entryPoint }];
    const roleSet = new Set();
    for (const consumer of consumers) {
      const consumerRoles = consumer.roles ?? surface.roles;
      for (const role of Array.isArray(consumerRoles) && consumerRoles.length > 0 ? consumerRoles : ['unknown']) roleSet.add(role);
    }

    for (const role of roleSet) {
      const applicableConsumers = consumers.filter((consumer) => {
        const consumerRoles = consumer.roles ?? surface.roles;
        return (Array.isArray(consumerRoles) && consumerRoles.length > 0 ? consumerRoles : ['unknown']).includes(role);
      });
      const consumerResults = applicableConsumers.map((consumer) => {
        const unknownFields = unknownSurfaceFields(surface, consumer);
        const proof = matchingEvidence(evidence, surface, role, consumer);
        const explicitException = matchingException(exceptions, surface, role, consumer);
        const accepted = exceptionResult(explicitException, surface, role, consumer);
        const classified = unknownFields.length > 0
          ? evidenceResult(STATUS.untested, 'unknown_metadata')
          : accepted ?? classifyEvidence({ build, surface, role, consumer, evidence: proof });
        return {
          consumerId: consumer.id,
          route: consumer.route ?? null,
          entryPoint: consumer.entryPoint ?? consumer.route ?? surface.entryPoint ?? 'unknown',
          sharedProofId: consumer.sharedProofId ?? proof?.sharedProofId ?? null,
          status: classified.status,
          reason: classified.reason,
          evidenceFile: proof?.file ?? null,
          exception: classified.exception ?? null,
          unknownFields,
        };
      });
      const statuses = consumerResults.map(({ status }) => status);
      const status = statuses.includes(STATUS.failed)
        ? STATUS.failed
        : statuses.includes(STATUS.untested)
          ? STATUS.untested
          : statuses.includes(STATUS.excepted)
            ? STATUS.excepted
            : STATUS.verified;
      const firstConsumer = applicableConsumers[0];
      const firstResult = consumerResults[0];
      const unknownFields = [...new Set(consumerResults.flatMap((result) => result.unknownFields))];

      entries.push({
        module: firstConsumer.module ?? surface.module ?? 'unknown',
        surfaceId: surface.id,
        parentId: surface.parentId ?? null,
        type: surface.type ?? 'unknown',
        purpose: surface.purpose ?? 'unknown',
        role,
        entryPoint: firstResult.entryPoint,
        requirement: surface.requirement ?? 'unknown',
        owner: surface.owner ?? 'unknown',
        revision: surface.revision ?? 'unknown',
        status,
        reason: status === STATUS.verified ? null : status === STATUS.failed ? 'consumer_failed' : status === STATUS.excepted ? 'owner_accepted_exception' : 'consumer_coverage_incomplete',
        consumers: consumerResults,
        sharedProofIds: [...new Set(consumerResults.map(({ sharedProofId }) => sharedProofId).filter(Boolean))],
        unknownFields,
      });
    }
  }

  for (const route of routeAudit) {
    if (route.classification !== 'unresolved_route' && route.classification !== 'unresolved_alias') continue;
    entries.push({
      module: route.module ?? 'unknown',
      surfaceId: `route-gap:${route.path}`,
      parentId: null,
      type: 'route',
      purpose: 'Unmapped route needs product reconciliation',
      role: 'unknown',
      entryPoint: route.path,
      requirement: 'R9 route coverage',
      owner: 'unknown',
      revision: route.revision ?? 'unknown',
      consumerId: route.path,
      sharedProofId: null,
      status: STATUS.untested,
      reason: 'route_has_no_surface',
      evidenceFile: null,
      unknownFields: ['owner', 'roles', 'surfaceId'],
      exception: null,
    });
  }

  const summary = countsFor(entries);
  const byModule = Object.fromEntries([...new Set(entries.map(({ module }) => module))].sort().map((module) => {
    const moduleEntries = entries.filter((entry) => entry.module === module);
    return [module, countsFor(moduleEntries)];
  }));

  return {
    build,
    entries,
    routeAudit,
    summary,
    byModule,
    openSurfaceIds: getOpenSurfaceIds(entries, surfaces),
    requiredEvidenceFields: ['build', 'role', 'surfaceId', 'consumerId', 'revision', 'file', 'checksRun', 'observedResults', 'result'],
    knownRoles: roles,
  };
}
