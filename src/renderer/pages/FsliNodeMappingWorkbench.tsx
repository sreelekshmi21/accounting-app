import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type {
  FSLINodeMappingRow,
  ReportingNodeOption,
  SaveFSLINodeMappingInput,
} from '../../electron-api';

interface FsliNodeMappingWorkbenchProps {
  onNavigateToReporting?: () => void;
  onNavigateToNotesSchedules?: () => void;
  onNavigateToMapping?: () => void;
}

type StatusFilterType = 'ALL' | 'MAPPED' | 'INHERITED' | 'UNMAPPED' | 'INVALID';

export default function FsliNodeMappingWorkbench({
  onNavigateToReporting,
  onNavigateToNotesSchedules,
  onNavigateToMapping,
}: FsliNodeMappingWorkbenchProps) {
  // Data state
  const [mappings, setMappings] = useState<FSLINodeMappingRow[]>([]);
  const [nodeOptions, setNodeOptions] = useState<ReportingNodeOption[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterType>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'SYSTEM' | 'USER'>('ALL');

  // Edit / Assignment Modal
  const [selectedFsli, setSelectedFsli] = useState<FSLINodeMappingRow | null>(null);
  const [modalNodeId, setModalNodeId] = useState<string>('');
  const [modalSearch, setModalSearch] = useState<string>('');
  const [savingMapping, setSavingMapping] = useState<boolean>(false);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  // Load Data from SQLite through IPC
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      if (window.electronAPI?.listFSLINodeMappings && window.electronAPI?.listReportingNodeOptions) {
        const [mappingRows, options] = await Promise.all([
          window.electronAPI.listFSLINodeMappings(),
          window.electronAPI.listReportingNodeOptions(),
        ]);
        setMappings(mappingRows);
        setNodeOptions(options);
      } else {
        // Fallback preview
        setMappings([]);
        setNodeOptions([]);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load FSLI-to-reporting-node mappings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Open edit modal
  const handleOpenAssignModal = (row: FSLINodeMappingRow) => {
    setSelectedFsli(row);
    setModalNodeId(row.reportingNodeId || '');
    setModalSearch('');
  };

  // Close modal
  const handleCloseModal = () => {
    setSelectedFsli(null);
    setModalNodeId('');
    setModalSearch('');
  };

  // Save mapping
  const handleSaveMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFsli || !modalNodeId) {
      showToast('Please select a valid Reporting Node.', 'error');
      return;
    }

    try {
      setSavingMapping(true);
      const input: SaveFSLINodeMappingInput = {
        fsliId: selectedFsli.fsliId,
        reportingNodeId: modalNodeId,
      };

      const res = await window.electronAPI.saveFSLINodeMapping(input);
      if (res.success) {
        const assignedNode = nodeOptions.find((n) => n.id === modalNodeId);
        showToast(
          `Successfully mapped "${selectedFsli.fsliName}" to ${assignedNode?.nodeName || modalNodeId} (${assignedNode?.nodeCode || ''})`,
          'success',
        );
        handleCloseModal();
        await loadData();
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to save mapping', 'error');
    } finally {
      setSavingMapping(false);
    }
  };

  // Delete/Revert explicit mapping
  const handleDeleteMapping = async (row: FSLINodeMappingRow) => {
    const confirmMsg = row.parentFsliId
      ? `Revert "${row.fsliName}" to inherit its parent's reporting line?`
      : `Clear reporting node mapping for "${row.fsliName}"?`;
    if (!window.confirm(confirmMsg)) return;

    try {
      setLoading(true);
      await window.electronAPI.deleteFSLINodeMapping(row.fsliId);
      showToast(`Explicit mapping removed for "${row.fsliName}".`, 'info');
      await loadData();
    } catch (err: any) {
      showToast(err?.message || 'Failed to remove mapping', 'error');
    } finally {
      setLoading(false);
    }
  };

  // Summary counts
  const summaryCounts = useMemo(() => {
    let explicitCount = 0;
    let inheritedCount = 0;
    let unmappedCount = 0;
    let invalidCount = 0;

    for (const m of mappings) {
      if (m.mappingStatus === 'MAPPED') explicitCount++;
      else if (m.mappingStatus === 'INHERITED') inheritedCount++;
      else if (m.mappingStatus === 'INVALID') invalidCount++;
      else unmappedCount++;
    }

    return {
      total: mappings.length,
      explicit: explicitCount,
      inherited: inheritedCount,
      unmapped: unmappedCount,
      invalid: invalidCount,
    };
  }, [mappings]);

  // Filtered rows
  const filteredRows = useMemo(() => {
    return mappings.filter((row) => {
      // Status filter
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'MAPPED' && row.mappingStatus !== 'MAPPED') return false;
        if (statusFilter === 'INHERITED' && row.mappingStatus !== 'INHERITED') return false;
        if (statusFilter === 'UNMAPPED' && row.mappingStatus !== 'UNMAPPED') return false;
        if (statusFilter === 'INVALID' && row.mappingStatus !== 'INVALID') return false;
      }

      // Category filter
      if (categoryFilter !== 'ALL' && row.category !== categoryFilter) return false;

      // Source filter
      if (sourceFilter !== 'ALL' && row.source !== sourceFilter) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchCode = row.fsliCode.toLowerCase().includes(q);
        const matchName = row.fsliName.toLowerCase().includes(q);
        const matchParent = (row.parentFsliName || '').toLowerCase().includes(q) || (row.parentFsliCode || '').toLowerCase().includes(q);
        const matchNode = (row.reportingNodeName || '').toLowerCase().includes(q) || (row.reportingNodeCode || '').toLowerCase().includes(q);
        const matchSchedule = (row.scheduleName || '').toLowerCase().includes(q) || (row.scheduleCode || '').toLowerCase().includes(q);
        if (!matchCode && !matchName && !matchParent && !matchNode && !matchSchedule) return false;
      }

      return true;
    });
  }, [mappings, statusFilter, categoryFilter, sourceFilter, searchQuery]);

  // Filtered modal options
  const modalFilteredNodes = useMemo(() => {
    if (!selectedFsli) return [];
    return nodeOptions.filter((opt) => {
      if (modalSearch.trim()) {
        const q = modalSearch.toLowerCase();
        const mCode = opt.nodeCode.toLowerCase().includes(q);
        const mName = opt.nodeName.toLowerCase().includes(q);
        const mSch = opt.scheduleName.toLowerCase().includes(q) || opt.scheduleCode.toLowerCase().includes(q);
        if (!mCode && !mName && !mSch) return false;
      }
      return true;
    });
  }, [nodeOptions, modalSearch, selectedFsli]);

  return (
    <div
      id="fsli-node-mapping-workbench"
      className="workbench-container"
      style={{
        padding: '24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        backgroundColor: '#0f172a',
        minHeight: '100vh',
        color: '#f8fafc',
      }}
    >
      {/* Toast Notification */}
      {toast && (
        <div
          id="mapping-toast"
          style={{
            position: 'fixed',
            top: '20px',
            right: '20px',
            zIndex: 9999,
            padding: '12px 20px',
            borderRadius: '8px',
            backgroundColor: toast.type === 'success' ? '#10b981' : toast.type === 'error' ? '#ef4444' : '#3b82f6',
            color: '#ffffff',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontWeight: 600,
          }}
        >
          <span>{toast.type === 'success' ? '✅' : toast.type === 'error' ? '❌' : 'ℹ️'}</span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header and Title */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <h1 style={{ margin: 0, fontSize: '1.7rem', fontWeight: 700, color: '#f8fafc' }}>
              FSLI-to-Reporting-Node Mapping
            </h1>
            <span
              className="badge"
              style={{
                backgroundColor: summaryCounts.unmapped > 0 ? '#f59e0b' : '#10b981',
                color: '#ffffff',
                padding: '4px 12px',
                borderRadius: '16px',
                fontSize: '0.8rem',
                fontWeight: 600,
              }}
            >
              {summaryCounts.unmapped > 0 ? `${summaryCounts.unmapped} Pending Mapping` : 'All Mapped'}
            </span>
          </div>
          <p style={{ margin: '4px 0 0 0', color: '#94a3b8', fontSize: '0.9rem' }}>
            Permanent database-driven assignment of Financial Statement Line Items (FSLIs) to Notes & Schedules reporting nodes (Notes 4-33).
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          {onNavigateToReporting && (
            <button
              id="btn-nav-reporting"
              className="btn btn-secondary"
              onClick={onNavigateToReporting}
              style={{
                padding: '8px 16px',
                background: '#1e293b',
                color: '#f8fafc',
                border: '1px solid #475569',
                borderRadius: '6px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>📊</span> Reporting & FSLI
            </button>
          )}
          {onNavigateToNotesSchedules && (
            <button
              id="btn-nav-notes"
              className="btn btn-secondary"
              onClick={onNavigateToNotesSchedules}
              style={{
                padding: '8px 16px',
                background: '#3b82f6',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>📑</span> Notes & Schedules (Notes 4-33)
            </button>
          )}
          <button
            id="btn-refresh-mappings"
            className="btn btn-primary"
            onClick={loadData}
            disabled={loading}
            style={{
              padding: '8px 16px',
              background: '#0ea5e9',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span>🔄</span> {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
        <div
          onClick={() => setStatusFilter('ALL')}
          style={{
            padding: '16px',
            background: statusFilter === 'ALL' ? '#1e293b' : '#0f172a',
            border: `1px solid ${statusFilter === 'ALL' ? '#38bdf8' : '#334155'}`,
            borderRadius: '8px',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#94a3b8', textTransform: 'uppercase' }}>Total FSLIs</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#f8fafc', marginTop: '4px' }}>
            {summaryCounts.total}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px' }}>Catalog & user line items</div>
        </div>

        <div
          onClick={() => setStatusFilter('MAPPED')}
          style={{
            padding: '16px',
            background: statusFilter === 'MAPPED' ? '#1e293b' : '#0f172a',
            border: `1px solid ${statusFilter === 'MAPPED' ? '#10b981' : '#334155'}`,
            borderRadius: '8px',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#94a3b8', textTransform: 'uppercase' }}>Explicitly Mapped</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#10b981', marginTop: '4px' }}>
            {summaryCounts.explicit}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px' }}>Direct schedule node links</div>
        </div>

        <div
          onClick={() => setStatusFilter('INHERITED')}
          style={{
            padding: '16px',
            background: statusFilter === 'INHERITED' ? '#1e293b' : '#0f172a',
            border: `1px solid ${statusFilter === 'INHERITED' ? '#818cf8' : '#334155'}`,
            borderRadius: '8px',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#94a3b8', textTransform: 'uppercase' }}>Inherited Mappings</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#818cf8', marginTop: '4px' }}>
            {summaryCounts.inherited}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px' }}>Borrowing parent FSLI line</div>
        </div>

        <div
          onClick={() => setStatusFilter('UNMAPPED')}
          style={{
            padding: '16px',
            background: statusFilter === 'UNMAPPED' ? '#1e293b' : '#0f172a',
            border: `1px solid ${statusFilter === 'UNMAPPED' ? '#f59e0b' : '#334155'}`,
            borderRadius: '8px',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#94a3b8', textTransform: 'uppercase' }}>Pending / Unmapped</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: summaryCounts.unmapped > 0 ? '#f59e0b' : '#10b981', marginTop: '4px' }}>
            {summaryCounts.unmapped}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px' }}>Requires schedule node link</div>
        </div>

        {summaryCounts.invalid > 0 && (
          <div
            onClick={() => setStatusFilter('INVALID')}
            style={{
              padding: '16px',
              background: statusFilter === 'INVALID' ? '#1e293b' : '#0f172a',
              border: `1px solid ${statusFilter === 'INVALID' ? '#ef4444' : '#334155'}`,
              borderRadius: '8px',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
          >
            <div style={{ fontSize: '0.8rem', color: '#94a3b8', textTransform: 'uppercase' }}>Incompatible / Invalid</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#ef4444', marginTop: '4px' }}>
              {summaryCounts.invalid}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px' }}>Account type mismatch</div>
          </div>
        )}
      </div>

      {/* Filter and Search Bar */}
      <div
        className="card"
        style={{
          padding: '16px',
          background: '#1e293b',
          borderRadius: '8px',
          border: '1px solid #334155',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '14px',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', flex: 1 }}>
          {/* Search Input */}
          <div style={{ minWidth: '280px', flex: 1 }}>
            <input
              id="input-search-fsli"
              type="text"
              placeholder="Search by FSLI code, name, parent, or reporting node..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                background: '#0f172a',
                border: '1px solid #475569',
                borderRadius: '6px',
                color: '#f8fafc',
                fontSize: '0.9rem',
              }}
            />
          </div>

          {/* Category Dropdown */}
          <div>
            <select
              id="select-category-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{
                padding: '8px 12px',
                background: '#0f172a',
                border: '1px solid #475569',
                borderRadius: '6px',
                color: '#f8fafc',
                fontSize: '0.9rem',
              }}
            >
              <option value="ALL">All Categories</option>
              <option value="Asset">Asset</option>
              <option value="Liability">Liability</option>
              <option value="Equity">Equity</option>
              <option value="Income">Income</option>
              <option value="Expense">Expense</option>
            </select>
          </div>

          {/* Source Dropdown */}
          <div>
            <select
              id="select-source-filter"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as any)}
              style={{
                padding: '8px 12px',
                background: '#0f172a',
                border: '1px solid #475569',
                borderRadius: '6px',
                color: '#f8fafc',
                fontSize: '0.9rem',
              }}
            >
              <option value="ALL">All Sources</option>
              <option value="USER">User-Created FSLIs</option>
              <option value="SYSTEM">System Standard FSLIs</option>
            </select>
          </div>
        </div>

        {/* Tab Quick Filters */}
        <div style={{ display: 'flex', gap: '6px' }}>
          {(['ALL', 'MAPPED', 'INHERITED', 'UNMAPPED'] as StatusFilterType[]).map((tab) => (
            <button
              key={tab}
              id={`tab-filter-${tab.toLowerCase()}`}
              onClick={() => setStatusFilter(tab)}
              style={{
                padding: '6px 12px',
                borderRadius: '4px',
                border: 'none',
                background: statusFilter === tab ? '#3b82f6' : '#334155',
                color: statusFilter === tab ? '#ffffff' : '#cbd5e1',
                fontSize: '0.85rem',
                cursor: 'pointer',
                fontWeight: statusFilter === tab ? 600 : 400,
              }}
            >
              {tab === 'ALL'
                ? `All (${summaryCounts.total})`
                : tab === 'MAPPED'
                ? `Explicit (${summaryCounts.explicit})`
                : tab === 'INHERITED'
                ? `Inherited (${summaryCounts.inherited})`
                : `Pending (${summaryCounts.unmapped})`}
            </button>
          ))}
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div
          className="alert alert-danger"
          style={{
            padding: '12px 16px',
            backgroundColor: '#7f1d1d',
            color: '#fecaca',
            borderRadius: '6px',
            border: '1px solid #991b1b',
          }}
        >
          <strong>Error:</strong> {error}
        </div>
      )}

      {/* Main Table */}
      <div
        className="card"
        style={{
          background: '#1e293b',
          borderRadius: '8px',
          border: '1px solid #334155',
          overflow: 'hidden',
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <table
            id="table-fsli-node-mappings"
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              textAlign: 'left',
              fontSize: '0.9rem',
            }}
          >
            <thead>
              <tr style={{ background: '#0f172a', borderBottom: '1px solid #334155', color: '#94a3b8' }}>
                <th style={{ padding: '12px 16px', fontWeight: 600 }}>FSLI Code</th>
                <th style={{ padding: '12px 16px', fontWeight: 600 }}>FSLI Name</th>
                <th style={{ padding: '12px 16px', fontWeight: 600 }}>Category</th>
                <th style={{ padding: '12px 16px', fontWeight: 600 }}>Parent FSLI</th>
                <th style={{ padding: '12px 16px', fontWeight: 600 }}>Assigned Reporting Node</th>
                <th style={{ padding: '12px 16px', fontWeight: 600 }}>Schedule / Note Line</th>
                <th style={{ padding: '12px 16px', fontWeight: 600 }}>Status & Link Type</th>
                <th style={{ padding: '12px 16px', fontWeight: 600, textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ padding: '36px', textAlign: 'center', color: '#64748b' }}>
                    {loading ? 'Loading mappings...' : 'No FSLIs match the selected filters.'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isPending = row.mappingStatus === 'UNMAPPED';
                  const isInherited = row.mappingStatus === 'INHERITED';
                  const isInvalid = row.mappingStatus === 'INVALID';
                  const isExplicit = row.mappingStatus === 'MAPPED';

                  return (
                    <tr
                      key={row.fsliId}
                      id={`row-fsli-${row.fsliCode}`}
                      style={{
                        borderBottom: '1px solid #334155',
                        background: isPending
                          ? 'rgba(245, 158, 11, 0.05)'
                          : isInvalid
                          ? 'rgba(239, 68, 68, 0.05)'
                          : 'transparent',
                      }}
                    >
                      {/* FSLI Code */}
                      <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontWeight: 600, color: '#38bdf8' }}>
                        {row.fsliCode}
                      </td>

                      {/* FSLI Name */}
                      <td style={{ padding: '12px 16px', color: '#f8fafc', fontWeight: 500 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span>{row.fsliName}</span>
                          {row.source === 'USER' && (
                            <span
                              style={{
                                fontSize: '0.7rem',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                background: '#3b82f6',
                                color: '#fff',
                              }}
                            >
                              USER
                            </span>
                          )}
                        </div>
                        {row.subCategory && (
                          <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>{row.subCategory}</div>
                        )}
                      </td>

                      {/* Category */}
                      <td style={{ padding: '12px 16px', color: '#cbd5e1' }}>
                        {row.category}
                      </td>

                      {/* Parent FSLI */}
                      <td style={{ padding: '12px 16px', color: '#94a3b8' }}>
                        {row.parentFsliName ? (
                          <div>
                            <span style={{ color: '#e2e8f0' }}>{row.parentFsliName}</span>
                            <div style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: '#64748b' }}>
                              {row.parentFsliCode}
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: '#475569' }}>— Top Level —</span>
                        )}
                      </td>

                      {/* Assigned Node */}
                      <td style={{ padding: '12px 16px' }}>
                        {row.reportingNodeName ? (
                          <div>
                            <div style={{ fontWeight: 600, color: isExplicit ? '#4ade80' : isInherited ? '#a5b4fc' : '#f87171' }}>
                              {row.reportingNodeName}
                            </div>
                            <div style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: '#94a3b8' }}>
                              {row.reportingNodeCode}
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: '#f59e0b', fontWeight: 600 }}>⚠️ Unassigned (Pending)</span>
                        )}
                      </td>

                      {/* Schedule / Note Line */}
                      <td style={{ padding: '12px 16px', color: '#cbd5e1' }}>
                        {row.scheduleName ? (
                          <div>
                            <span>{row.scheduleNumber ? `Note ${row.scheduleNumber}: ` : ''}{row.scheduleName}</span>
                            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{row.statementCode === 'BS' ? 'Balance Sheet' : 'Income & Expenditure'}</div>
                          </div>
                        ) : (
                          <span style={{ color: '#64748b' }}>— None —</span>
                        )}
                      </td>

                      {/* Mapping Status Badge */}
                      <td style={{ padding: '12px 16px' }}>
                        {isExplicit && (
                          <span
                            className="badge"
                            style={{
                              backgroundColor: '#065f46',
                              color: '#6ee7b7',
                              padding: '4px 10px',
                              borderRadius: '12px',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                            }}
                          >
                            ✅ Explicit
                          </span>
                        )}
                        {isInherited && (
                          <span
                            className="badge"
                            title={`Inherited from parent FSLI "${row.inheritedFromFsliName}"`}
                            style={{
                              backgroundColor: '#3730a3',
                              color: '#c7d2fe',
                              padding: '4px 10px',
                              borderRadius: '12px',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                            }}
                          >
                            🔗 Inherited
                          </span>
                        )}
                        {isPending && (
                          <span
                            className="badge"
                            style={{
                              backgroundColor: '#78350f',
                              color: '#fde68a',
                              padding: '4px 10px',
                              borderRadius: '12px',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                            }}
                          >
                            ⚠️ Pending Node
                          </span>
                        )}
                        {isInvalid && (
                          <span
                            className="badge"
                            title={row.compatibilityMessage || 'Incompatible mapping'}
                            style={{
                              backgroundColor: '#991b1b',
                              color: '#fecaca',
                              padding: '4px 10px',
                              borderRadius: '12px',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                            }}
                          >
                            ❌ Incompatible
                          </span>
                        )}
                      </td>

                      {/* Action */}
                      <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                          <button
                            id={`btn-assign-node-${row.fsliCode}`}
                            onClick={() => handleOpenAssignModal(row)}
                            style={{
                              padding: '6px 12px',
                              background: isPending ? '#f59e0b' : '#3b82f6',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: '4px',
                              fontSize: '0.8rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {isPending ? 'Assign Node' : 'Change Node'}
                          </button>

                          {row.parentFsliId && isExplicit && (
                            <button
                              id={`btn-revert-node-${row.fsliCode}`}
                              onClick={() => handleDeleteMapping(row)}
                              title="Revert to inherited parent line"
                              style={{
                                padding: '6px 10px',
                                background: '#334155',
                                color: '#cbd5e1',
                                border: '1px solid #475569',
                                borderRadius: '4px',
                                fontSize: '0.8rem',
                                cursor: 'pointer',
                              }}
                            >
                              Revert
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Assignment Modal */}
      {selectedFsli && (
        <div
          id="modal-assign-node"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            backdropFilter: 'blur(4px)',
          }}
        >
          <div
            style={{
              background: '#1e293b',
              border: '1px solid #334155',
              borderRadius: '12px',
              width: '90%',
              maxWidth: '680px',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: '20px',
                borderBottom: '1px solid #334155',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: '1.25rem', color: '#f8fafc' }}>
                  Assign Reporting Node to FSLI
                </h2>
                <div style={{ fontSize: '0.85rem', color: '#94a3b8', marginTop: '4px' }}>
                  Target FSLI: <strong style={{ color: '#38bdf8' }}>{selectedFsli.fsliName}</strong> ({selectedFsli.fsliCode})
                </div>
              </div>
              <button
                id="btn-close-modal"
                onClick={handleCloseModal}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  fontSize: '1.5rem',
                  cursor: 'pointer',
                }}
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSaveMapping} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div style={{ padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Details Banner */}
                <div style={{ background: '#0f172a', padding: '12px 16px', borderRadius: '6px', border: '1px solid #334155', fontSize: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span><strong>Category:</strong> {selectedFsli.category}</span>
                    <span><strong>Source:</strong> {selectedFsli.source}</span>
                    <span><strong>Parent:</strong> {selectedFsli.parentFsliName || 'None (Top-Level)'}</span>
                  </div>
                </div>

                {/* Node Search */}
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#e2e8f0', marginBottom: '6px' }}>
                    Search Reporting Nodes
                  </label>
                  <input
                    id="input-modal-node-search"
                    type="text"
                    placeholder="Search node by name or code (e.g. Festival, Purchases, Bank)..."
                    value={modalSearch}
                    onChange={(e) => setModalSearch(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      background: '#0f172a',
                      border: '1px solid #475569',
                      borderRadius: '6px',
                      color: '#f8fafc',
                    }}
                  />
                </div>

                {/* Node Options Selector List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#e2e8f0' }}>
                    Select Destination Reporting Node *
                  </label>
                  <div
                    style={{
                      maxHeight: '260px',
                      overflowY: 'auto',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      background: '#0f172a',
                    }}
                  >
                    {modalFilteredNodes.length === 0 ? (
                      <div style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>
                        No reporting nodes match "{modalSearch}".
                      </div>
                    ) : (
                      modalFilteredNodes.map((opt) => {
                        const isSelected = modalNodeId === opt.id;
                        const isCompatible = opt.category === selectedFsli.category || (selectedFsli.category === 'Expense' && opt.nodeCode === 'N_11_TOT');

                        return (
                          <div
                            key={opt.id}
                            id={`option-node-${opt.nodeCode}`}
                            onClick={() => setModalNodeId(opt.id)}
                            style={{
                              padding: '10px 14px',
                              borderBottom: '1px solid #1e293b',
                              cursor: 'pointer',
                              background: isSelected ? 'rgba(59, 130, 246, 0.2)' : 'transparent',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              borderLeft: isSelected ? '4px solid #38bdf8' : '4px solid transparent',
                            }}
                          >
                            <div>
                              <div style={{ fontWeight: isSelected ? 700 : 500, color: isSelected ? '#38bdf8' : '#f8fafc' }}>
                                {opt.nodeName}
                              </div>
                              <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                                Note {opt.scheduleNumber}: {opt.scheduleName} • <span style={{ fontFamily: 'monospace' }}>{opt.nodeCode}</span>
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              {isCompatible ? (
                                <span style={{ fontSize: '0.75rem', color: '#4ade80' }}>✔ Compatible</span>
                              ) : (
                                <span style={{ fontSize: '0.75rem', color: '#f87171' }}>⚠️ Category Differs</span>
                              )}
                              <input
                                type="radio"
                                name="selectedNode"
                                checked={isSelected}
                                onChange={() => setModalNodeId(opt.id)}
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div
                style={{
                  padding: '16px 20px',
                  borderTop: '1px solid #334155',
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '12px',
                  background: '#1e293b',
                }}
              >
                <button
                  type="button"
                  id="btn-cancel-modal"
                  onClick={handleCloseModal}
                  style={{
                    padding: '8px 16px',
                    background: '#334155',
                    color: '#cbd5e1',
                    border: 'none',
                    borderRadius: '6px',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  id="btn-save-mapping"
                  disabled={!modalNodeId || savingMapping}
                  style={{
                    padding: '8px 20px',
                    background: '#10b981',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    fontWeight: 600,
                    cursor: !modalNodeId || savingMapping ? 'not-allowed' : 'pointer',
                    opacity: !modalNodeId || savingMapping ? 0.6 : 1,
                  }}
                >
                  {savingMapping ? 'Saving...' : 'Save Mapping'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
