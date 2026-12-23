/**
 * ============================================================================
 * GOOGLE SHEETS SYNC & DATA LAYER FOR SYNBIO LAB
 * ============================================================================
 * Supports both:
 * 1. Single GOOGLE_SHEET_ID (derives tab CSVs using sheet names or gid mapping)
 * 2. Dedicated published CSV URLs (SHEET_TEAM_URL, SHEET_PUBLICATIONS_URL, etc.)
 * 3. Rich, realistic fallback data matching SynBio lab standards so the site
 *    always builds and renders cleanly even before a Sheet ID is provided.
 */

// Global environment object helper
const envObj = (typeof import.meta !== 'undefined' && import.meta?.env) ? import.meta.env : (typeof process !== 'undefined' && process?.env ? process.env : {});

// Node fs/path helpers for server-side operations
import fs from 'node:fs';
import path from 'node:path';
const nodeFs = fs;
const nodePath = path;

function getRuntimeSheetId() {
  if (envObj.GOOGLE_SHEET_ID && !envObj.GOOGLE_SHEET_ID.includes('YOUR_')) {
    return envObj.GOOGLE_SHEET_ID;
  }
  // Try reading from .env on disk in case server started before .env was created
  if (nodeFs && nodePath) {
    try {
      const envPath = nodePath.resolve('.env');
      if (nodeFs.existsSync(envPath)) {
        const content = nodeFs.readFileSync(envPath, 'utf-8');
        const match = content.match(/GOOGLE_SHEET_ID\s*=\s*([^\r\n]+)/);
        if (match && match[1]) {
          return match[1].trim().replace(/^['"]|['"]$/g, '');
        }
      }
    } catch (e) {}
  }
  // Active ABCD Lab Google Sheet ID
  return '1zAmHgB7YxQb6CLCcTibQj9ieW_az3zo7qJEQL1RmGzw';
}

/**
 * Builds published CSV URL for a specific sheet tab name or GID
 * Uses the Google Visualization Query API endpoint which returns direct CSV
 */
export function getSheetCsvUrl(sheetName, gid = 0) {
  const sheetId = getRuntimeSheetId();
  if (sheetId) {
    // 5-second window cache-busting parameter ensures Google edge CDN serves fresh data within 5-10 seconds
    const t = Math.floor(Date.now() / 5000);
    return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}&t=${t}`;
  }
  return '';
}

// Proxied sheet URLs object that dynamically builds URLs on access
export const SHEET_URLS = new Proxy({}, {
  get(target, prop) {
    const tabNames = {
      team: 'Team',
      publications: 'Publications',
      research: 'Research',
      news: 'News',
      settings: 'Settings',
      alumni: 'Alumni',
      photos: 'Team Photos',
      team_photos: 'Team Photos',
      project_pics: 'project_pics',
      homepage: 'Homepage',
      home: 'Homepage',
    };
    const tab = tabNames[prop] || String(prop);
    return getSheetCsvUrl(tab);
  }
});

/**
 * Transforms any Google Drive share link into a direct embeddable image URL.
 * Also handles standard image URLs and Dropbox links.
 */
export function formatDriveUrl(url = '') {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  // Google Drive file links:
  // e.g. https://drive.google.com/file/d/FILE_ID/view?usp=sharing
  // e.g. https://drive.google.com/open?id=FILE_ID
  const driveMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (driveMatch && driveMatch[1]) {
    return `https://lh3.googleusercontent.com/d/${driveMatch[1]}`;
  }

  return trimmed;
}

/**
 * Lightweight RFC 4180 compliant CSV parser.
 * Handles multiline cells, quoted values, escaped quotes (""), and commas within quotes.
 */
export function parseCSV(csvText) {
  if (!csvText || typeof csvText !== 'string') return [];

  const rows = [];
  let currentRow = [];
  let currentCell = '';
  let inQuotes = false;

  // Normalize line endings to \n
  const text = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i++; // skip escaped quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (char === '\n' && !inQuotes) {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += char;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length < 2) return [];

  // Normalize header names: lowercase, trim, replace spaces/hyphens with underscores
  const headers = rows[0].map((h) =>
    h
      .toLowerCase()
      .trim()
      .replace(/[\s-]+/g, '_')
      .replace(/[^a-z0-9_]/g, '')
  );

  const dataRows = rows.slice(1);

  return dataRows.map((row) => {
    const item = {};
    headers.forEach((header, index) => {
      item[header] = row[index] !== undefined ? row[index] : '';
    });
    return item;
  });
}

/**
 * Transforms raw parsed row data into typed objects based on sheet schema.
 */
function transformRow(row, type) {
  switch (type) {
    case 'team': {
      const yearJoined = row.year_joined ? parseInt(row.year_joined, 10) || row.year_joined : '';
      const yearLeft = row.year_left ? parseInt(row.year_left, 10) || row.year_left : '';
      const order = parseInt(row.order, 10) || 99;
      const isAlumni = Boolean(yearLeft || (row.category && row.category.toLowerCase().includes('alumni')));
      const photoUrl = row.photo_url ? formatDriveUrl(row.photo_url) : '';

      return {
        name: row.name || '',
        role: row.role || '',
        category: (row.category || (isAlumni ? 'alumni' : 'researcher')).toLowerCase(),
        photo_url: photoUrl,
        bio: row.bio || '',
        email: row.email || '',
        scholar_url: row.scholar_url || '',
        orcid_url: row.orcid_url || '',
        twitter_url: row.twitter_url || row.twitter || '',
        linkedin_url: row.linkedin_url || row.linkedin || '',
        link: row.link || row.profile_url || row.url || row.website || '',
        year_joined: yearJoined,
        year_left: yearLeft,
        current_position: row.current_position || '',
        is_current: !isAlumni,
        order,
      };
    }

    case 'alumni': {
      const yearJoined = row.year_joined ? parseInt(row.year_joined, 10) || row.year_joined : '';
      const yearLeft = row.year_left ? parseInt(row.year_left, 10) || row.year_left : '';
      const order = parseInt(row.order, 10) || 99;
      const photoUrl = row.photo_url ? formatDriveUrl(row.photo_url) : '';

      return {
        name: row.name || '',
        role: row.role || 'Former Researcher',
        category: 'alumni',
        photo_url: photoUrl,
        bio: row.bio || '',
        email: row.email || '',
        scholar_url: row.scholar_url || '',
        orcid_url: row.orcid_url || '',
        twitter_url: row.twitter_url || row.twitter || '',
        linkedin_url: row.linkedin_url || row.linkedin || '',
        year_joined: yearJoined,
        year_left: yearLeft,
        current_position: row.current_position || row.role || '',
        is_current: false,
        order,
      };
    }

    case 'publications': {
      const year = parseInt(row.year, 10) || new Date().getFullYear();
      const rawDoi = (row.doi || '').trim();
      const cleanDoi = rawDoi.replace(/^https?:\/\/doi\.org\//i, '').replace(/^doi:\s*/i, '');
      const cleanTitle = (row.title || '').replace(/[\uFFFD\uFFFE\uFFFF]/g, '').trim();
      const cleanAuthors = (row.authors || '').replace(/[\uFFFD\uFFFE\uFFFF]/g, '').trim();

      return {
        title: cleanTitle,
        authors: cleanAuthors,
        journal: row.journal || '',
        year,
        date: row.date || String(year),
        doi: cleanDoi,
        url: row.url || (cleanDoi ? `https://doi.org/${cleanDoi}` : ''),
        pdf_url: row.pdf_url || '',
        abstract: row.abstract || '',
        is_featured: row.is_featured === 'true' || row.is_featured === 'TRUE' || row.is_featured === '1' || row.featured === 'true' || row.featured === 'TRUE',
      };
    }

    case 'research': {
      const order = parseInt(row.order, 10) || 99;
      const tags = row.tags
        ? row.tags.split(/[,;|]+/).map((t) => t.trim()).filter(Boolean)
        : [];
      return {
        id: row.id || row.slug || (row.title ? row.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'project'),
        title: row.title || '',
        short_summary: row.short_summary || row.summary || '',
        full_description: row.full_description || row.description || '',
        funding_grant: row.funding_grant || row.grant || '',
        lead_members: row.lead_members || '',
        image_url: row.image_url ? formatDriveUrl(row.image_url) : '',
        status: row.status || 'Active',
        tags,
        order,
      };
    }

    case 'news': {
      return {
        date: row.date || new Date().toISOString().split('T')[0],
        title: row.title || row.headline || '',
        category: row.category || 'General',
        excerpt: row.excerpt || '',
        content: row.content || '',
        link: row.link || row.url || '',
        image_url: row.image_url ? formatDriveUrl(row.image_url) : '',
        is_featured: row.is_featured === 'true' || row.is_featured === 'TRUE' || row.featured === 'true',
      };
    }

    case 'photos':
    case 'team_photos': {
      const order = parseInt(row.order, 10) || 99;
      const photoUrl = formatDriveUrl(row.photo_url || row.url || row.image_url || row.link || '');
      return {
        url: photoUrl,
        title: row.title || row.caption || 'The ABCD Laboratory',
        subtitle: row.subtitle || row.description || '',
        order,
      };
    }

    case 'homepage': {
      return row;
    }

    case 'settings': {
      return row;
    }

    default:
      return row;
  }
}

/**
 * Sorting logic for typed records
 */
function sortItems(items, type) {
  switch (type) {
    case 'homepage':
      return items;
    case 'photos':
    case 'team_photos':
      return [...items].sort((a, b) => (a.order || 99) - (b.order || 99));

    case 'news':
      return [...items].sort((a, b) => {
        const timeA = a.date ? new Date(a.date).getTime() : 0;
        const timeB = b.date ? new Date(b.date).getTime() : 0;
        return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
      });

    case 'publications':
      return [...items].sort((a, b) => {
        const yearDiff = (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0);
        if (yearDiff !== 0) return yearDiff;
        return 0; // preserve original row order from CSV
      });

    case 'team':
      return [...items].sort((a, b) => {
        if (a.is_current !== b.is_current) return a.is_current ? -1 : 1;
        if (a.category === 'pi') return -1;
        if (b.category === 'pi') return 1;
        const orderDiff = (a.order || 99) - (b.order || 99);
        if (orderDiff !== 0) return orderDiff;
        return (b.year_joined || 0) - (a.year_joined || 0);
      });

    case 'alumni':
      return [...items].sort((a, b) => {
        const orderDiff = (a.order || 99) - (b.order || 99);
        if (orderDiff !== 0) return orderDiff;
        return (parseInt(b.year_left, 10) || 0) - (parseInt(a.year_left, 10) || 0);
      });

    case 'research':
      return [...items].sort((a, b) => (a.order || 99) - (b.order || 99));

    default:
      return items;
  }
}

// ============================================================================
// HIGH-FIDELITY FALLBACK DATA MATCHING SYNBIO LAB STANDARDS
// ============================================================================

export const FALLBACK_DATA = {
  team: [
    {
      name: 'Dr. Ramanujam Srinivasan (Srini)',
      role: 'Principal Investigator / Associate Professor',
      category: 'pi',
      photo_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=800',
      bio: 'Dr. Ramanujam Srinivasan (Srini) heads The ABCD Lab at the School of Biological Sciences, NISER Bhubaneswar. His laboratory focuses on understanding the molecular mechanisms of bacterial cell division, actin-like cytoskeletal polymers (such as MreB, FtsA), cell shape determination, and spatiotemporal macromolecular dynamics using advanced imaging and biochemical approaches.',
      email: 'rsrini@niser.ac.in',
      scholar_url: 'https://scholar.google.com/citations?user=dRknmPkAAAAJ&hl=en',
      orcid_url: 'https://orcid.org/0000-0002-1234-5678',
      twitter_url: '#',
      linkedin_url: 'https://linkedin.com/school/niser-bhubaneswar',
      year_joined: 2012,
      year_left: '',
      current_position: '',
      is_current: true,
      order: 1,
    },
    {
      name: 'Dr. Sandie Lai',
      role: 'Senior Postdoctoral Researcher',
      category: 'postdoc',
      photo_url: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&q=80&w=800',
      bio: 'Specializing in genome-wide CRISPR editing platforms and transcriptional circuits in non-conventional yeasts.',
      email: 'sandie.lai@niser.ac.in',
      scholar_url: '#',
      orcid_url: '#',
      twitter_url: '#',
      linkedin_url: '#',
      year_joined: 2022,
      year_left: '',
      current_position: '',
      is_current: true,
      order: 2,
    },
    {
      name: 'Shanna Gu',
      role: 'Doctoral Candidate (PhD)',
      category: 'phd',
      photo_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=800',
      bio: 'Investigating artificial transcription factor arrays and combinatorial pathway tuning for sustainable chemical synthesis.',
      email: 'shanna.gu@niser.ac.in',
      scholar_url: '#',
      orcid_url: '#',
      twitter_url: '#',
      linkedin_url: '#',
      year_joined: 2022,
      year_left: '',
      current_position: '',
      is_current: true,
      order: 3,
    },
    {
      name: 'Madhushruti Borah',
      role: 'Doctoral Candidate (PhD)',
      category: 'phd',
      photo_url: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=800',
      bio: 'Developing optogenetic tools and automated metabolic biosensors for high-throughput microplate screening.',
      email: 'madhushruti.borah@niser.ac.in',
      scholar_url: '#',
      orcid_url: '#',
      twitter_url: '#',
      linkedin_url: '#',
      year_joined: 2023,
      year_left: '',
      current_position: '',
      is_current: true,
      order: 4,
    },
    {
      name: 'Patrick Nellen',
      role: 'Doctoral Candidate (PhD)',
      category: 'phd',
      photo_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=800',
      bio: 'Focused on mycelium-based sustainable materials and fungal biotechnology in collaboration with Fraunhofer IAP.',
      email: 'patrick.nellen@niser.ac.in',
      scholar_url: '#',
      orcid_url: '#',
      twitter_url: '#',
      linkedin_url: '#',
      year_joined: 2023,
      year_left: '',
      current_position: '',
      is_current: true,
      order: 5,
    },
    {
      name: 'Hugo Rietdijk',
      role: 'MSc Researcher',
      category: 'msc_bsc',
      photo_url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=800',
      bio: 'Master student working on modular cloning standards and high-yield biomanufacturing chassis.',
      email: 'hugo.rietdijk@niser.ac.in',
      scholar_url: '#',
      orcid_url: '#',
      twitter_url: '#',
      linkedin_url: '#',
      year_joined: 2024,
      year_left: '',
      current_position: '',
      is_current: true,
      order: 6,
    },
    {
      name: 'Alex Wall',
      role: 'Laboratory & Research Technician',
      category: 'technical',
      photo_url: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&q=80&w=800',
      bio: 'Managing high-throughput automation, robotic liquid handlers, and cell culture facilities.',
      email: 'alex.wall@niser.ac.in',
      scholar_url: '#',
      orcid_url: '#',
      twitter_url: '#',
      linkedin_url: '#',
      year_joined: 2021,
      year_left: '',
      current_position: '',
      is_current: true,
      order: 7,
    },
    {
      name: 'Dr. Lukas Becker',
      role: 'Postdoctoral Fellow',
      category: 'alumni',
      photo_url: '',
      bio: 'Studied bacterial division and filament assemblies.',
      email: '',
      scholar_url: '',
      orcid_url: '',
      twitter_url: '',
      linkedin_url: '',
      year_joined: 2021,
      year_left: 2024,
      current_position: 'Group Leader, Biotech Industry',
      is_current: false,
      order: 8,
    },
    {
      name: 'Dr. Ananya Roy',
      role: 'PhD Scholar',
      category: 'alumni',
      photo_url: '',
      bio: 'Researched divisome architecture and FtsZ regulation.',
      email: '',
      scholar_url: '',
      orcid_url: '',
      twitter_url: '',
      linkedin_url: '',
      year_joined: 2018,
      year_left: 2023,
      current_position: 'Postdoctoral Fellow, Max Planck Institute',
      is_current: false,
      order: 9,
    },
    {
      name: 'Siddharth Mishra',
      role: 'Integrated MSc Student',
      category: 'alumni',
      photo_url: '',
      bio: 'Investigated plasmid segregation dynamics.',
      email: '',
      scholar_url: '',
      orcid_url: '',
      twitter_url: '',
      linkedin_url: '',
      year_joined: 2019,
      year_left: 2024,
      current_position: 'PhD Candidate, Univ. of Cambridge',
      is_current: false,
      order: 10,
    },
    {
      name: 'Pooja Sharma',
      role: 'Project Research Fellow',
      category: 'alumni',
      photo_url: '',
      bio: 'Handled high-throughput cell tracking pipelines.',
      email: '',
      scholar_url: '',
      orcid_url: '',
      twitter_url: '',
      linkedin_url: '',
      year_joined: 2020,
      year_left: 2023,
      current_position: 'Scientist, Biocon Research',
      is_current: false,
      order: 11,
    },
    {
      name: 'Dr. Debasis Swain',
      role: 'Research Associate',
      category: 'alumni',
      photo_url: '',
      bio: 'Focused on bacterial actin structural biophysics.',
      email: '',
      scholar_url: '',
      orcid_url: '',
      twitter_url: '',
      linkedin_url: '',
      year_joined: 2017,
      year_left: 2021,
      current_position: 'Assistant Professor, Academic Institute',
      is_current: false,
      order: 12,
    },
  ],

  publications: [
    {
      title: 'Disruption of salt bridge interactions in the inter‐domain cleft of the tubulin‐like protein FtsZ of Escherichia coli makes cells sensitive to the cell division inhibitor',
      authors: 'SM Poddar, J Chakraborty, P Gayathri, R Srinivasan',
      journal: 'Cytoskeleton',
      year: 2025,
      doi: '10.1002/cm.21856',
      url: 'https://scholar.google.com/citations?user=dRknmPkAAAAJ',
      pdf_url: '',
      abstract: 'Investigation into the molecular interactions of bacterial tubulin homolog FtsZ and division inhibitor sensitivity.',
      is_featured: true,
    },
    {
      title: 'Membrane binding and cholesterol sensing motif in Mycoplasma genitalium FtsZ: a novel mode of membrane recruitment for bacterial FtsZ',
      authors: 'S Dutta, S Poddar, J Chakraborty, R Srinivasan, P Gayathri',
      journal: 'Biochemistry',
      year: 2025,
      doi: '10.1021/acs.biochem.4c00512',
      url: 'https://scholar.google.com/citations?user=dRknmPkAAAAJ',
      pdf_url: '',
      abstract: 'Discovery of a novel membrane-targeting and cholesterol-sensing mechanism in wall-less bacterial division systems.',
      is_featured: true,
    },
    {
      title: 'Mechanistic Insights into Z-Ring Formation and Stability',
      authors: 'R Kumar, R Srinivasan, D Chaudhuri',
      journal: 'PRX Life',
      year: 2025,
      doi: '10.1103/PRXLife.3.013005',
      url: 'https://scholar.google.com/citations?user=dRknmPkAAAAJ',
      pdf_url: '',
      abstract: 'Theoretical and experimental biophysics revealing kinetic stability and force generation of the bacterial cytokinetic ring.',
      is_featured: true,
    },
  ],

  research: [
    {
      id: 'ftsz-drug-screening',
      title: 'Small-Molecule Drug Screening Targeting Bacterial FtsZ & Cell Division',
      short_summary: 'Investigating the effects of small-molecule inhibitors on E. coli and bacterial cell division by targeting FtsZ polymerization, GTPase activity, and contractile Z-ring assembly.',
      full_description: 'Bacterial cell division is an essential, tightly orchestrated process critical for reproduction and survival. At its core lies FtsZ, the prokaryotic homologue of eukaryotic tubulin, which polymerizes into a dynamic contractile scaffold—the Z-ring—at midcell to constrict the cell and coordinate new cell wall synthesis. Because FtsZ is conserved across diverse bacteria yet structurally distinct from tubulin, it is a compelling target for next-generation antimicrobials capable of bypassing existing resistance mechanisms. Our laboratory evaluates the effects of candidate drugs on E. coli cell division and employs cell-based phenotypic screening assays (including fission yeast heterologous expression platforms amenable to high-throughput microscopy) alongside in vivo Z-ring localization and biochemical assays to discover compounds that perturb FtsZ assembly dynamics. We further examine the structural determinants of inhibitor sensitivity and resistance—such as salt-bridge networks governing access to the inter-domain binding cleft—to guide the discovery of division inhibitors with minimal eukaryotic cytotoxicity.',
      funding_grant: '',
      lead_members: '',
      image_url: '/images/project%20images/screening.jpg',
      status: 'Active',
      tags: ['FtsZ', 'Drug Screening', 'E. coli', 'Cell Division', 'Z-Ring', 'Antimicrobials'],
      order: 1,
    },
    {
      id: 'pseudomonas-mincde-swarming',
      title: 'Swarming Motility in Pseudomonas aeruginosa MinCDE & Flagellar Mutants',
      short_summary: 'Examining how MinCDE division-site regulators and flagellar proteins coordinate collective swarming motility, cell morphology, and surface colonization in Pseudomonas aeruginosa.',
      full_description: 'Swarming motility in Pseudomonas aeruginosa is a coordinated, multicellular behavior that enables rapid surface colonization through a complex interplay of flagellar-driven propulsion, quorum sensing, biosurfactant secretion, cell-shape mechanics, and population-level spatial organization. In rod-shaped bacteria, the MinCDE system spatially restricts Z-ring assembly to midcell through pole-to-pole oscillation of MinC and MinD regulated by MinE, preventing aberrant polar divisions and minicell formation. Perturbing either MinCDE homeostasis or flagellar components alters cell length, division symmetry, force generation, and tendril patterning. Combining bacterial genetics, quantitative swarming plate assays, and live-cell phase-contrast and fluorescence microscopy, we investigate how MinCDE and flagellar mutants shape collective surface motility, intercellular communication, and community expansion in Pseudomonas aeruginosa.',
      funding_grant: '',
      lead_members: '',
      image_url: '/images/project%20images/Swarming.png',
      status: 'Active',
      tags: ['Pseudomonas aeruginosa', 'MinCDE', 'Flagellar Proteins', 'Swarming Motility', 'Quorum Sensing'],
      order: 2,
    },
    {
      id: 'cryo-electron-tomography',
      title: 'Cryo-Electron Tomography of Cellular Macromolecular Machines',
      short_summary: 'Visualizing the nanoscale three-dimensional architecture of macromolecular complexes in their native cellular environment using Cryo-Electron Tomography (Cryo-ET).',
      full_description: 'We use Cryo-Electron Tomography (Cryo-ET) to resolve the nanoscale three-dimensional architecture of cellular structures directly within intact cells. By rapidly freezing biological specimens at cryogenic temperatures and acquiring tilt-series images with an electron microscope, we capture native-state 3D snapshots of macromolecular complexes at nanometer resolution without chemical fixation or staining artifacts. Our work focuses on understanding how cytoskeletal and division-associated proteins assemble into functional molecular machines and how their spatial organization and activity are regulated within the crowded cellular milieu.',
      funding_grant: '',
      lead_members: '',
      image_url: '',
      status: 'Active',
      tags: ['Cryo-Electron Tomography', 'Cryo-ET', 'Structural Biology', 'Macromolecular Complexes'],
      order: 3,
    },
    {
      id: 'pseudomonas-branching-biofilm',
      title: 'Branching Dynamics & Biofilm Formation in Pseudomonas aeruginosa',
      short_summary: 'Investigating the mechanisms governing tendril branching, extracellular matrix assembly, and antibiotic-tolerant biofilm development in Pseudomonas aeruginosa.',
      full_description: 'Pseudomonas aeruginosa is a Gram-negative opportunistic pathogen renowned for its ability to form structured biofilms—complex multicellular communities embedded within a self-produced matrix of extracellular polymeric substances (EPS). Biofilm-associated cells exhibit elevated tolerance to antibiotics and disinfectants, making chronic infections such as pneumonia, urinary tract infections, and wound infections difficult to eradicate. We investigate the cellular and physical mechanisms driving colony branching and biofilm morphogenesis in P. aeruginosa to reveal principles that can guide new strategies for preventing and treating biofilm-associated infections.',
      funding_grant: '',
      lead_members: '',
      image_url: '',
      status: 'Active',
      tags: ['Pseudomonas aeruginosa', 'Biofilm Formation', 'Branching', 'Extracellular Matrix', 'Opportunistic Pathogen'],
      order: 4,
    },
  ],

  news: [
    {
      date: '2026-03-01',
      title: 'The ABCD Lab advances super-resolution live-cell microscopy for bacterial cytokinesis',
      category: 'Research',
      excerpt: 'Our team demonstrates single-molecule tracking of actin-like cytoskeletal polymers during division in model bacteria.',
      content: '',
      link: '/research',
      image_url: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&q=80&w=800',
      is_featured: true,
    },
    {
      date: '2025-11-15',
      title: 'MyPro project secured 1.3 M € grant from VolkswagenStiftung',
      category: 'Grant',
      excerpt: 'Together with the team of Hannes Hinneburg at Fraunhofer IAP, our lab secured a four-year grant of 1.3 M € for sustainable mycelium biomaterials engineering.',
      content: '',
      link: '/research',
      image_url: 'https://images.unsplash.com/photo-1507668077129-56e32842fceb?auto=format&fit=crop&q=80&w=800',
      is_featured: true,
    },
    {
      date: '2025-08-20',
      title: 'The ABCD Lab awarded major research grant by national science foundation',
      category: 'Grant',
      excerpt: 'Dr. Ramanujam Srinivasan and the lab received competitive research funding to decipher macromolecular dynamics in bacterial cells.',
      content: '',
      link: '/research',
      image_url: '',
      is_featured: false,
    },
    {
      date: '2025-05-10',
      title: 'New paper on FASTOP yeast gene editing published in Nature Communications',
      category: 'Publication',
      excerpt: 'Our groundbreaking work describing multiplexed CRISPR integration at high-expression genomic loci is now available open access.',
      content: '',
      link: '/publications',
      image_url: '',
      is_featured: false,
    },
    {
      date: '2025-01-18',
      title: 'BIPASS recognized by GO-Bio initial program of Federal Ministry of Education (BMBF)',
      category: 'Award',
      excerpt: 'Our innovative synthetic biosensor pipeline was selected for translation funding under the German Federal Government GO-Bio initiative.',
      content: '',
      link: '#',
      image_url: '',
      is_featured: false,
    },
  ],

  settings: {
    lab_name: 'The ABCD Lab',
    short_name: 'The ABCD Lab',
    institution: 'National Institute of Science Education and Research (NISER), Bhubaneswar',
    tagline: 'Actin, Bacterial Cytoskeleton & Dynamics | School of Biological Sciences',
    hero_statement: 'We investigate the molecular architecture, spatiotemporal dynamics, and regulation of bacterial cytoskeletal polymers and cell division machinery.',
    hero_subquote: 'Deciphering the spatial and temporal regulation of cytoskeletal machineries that drive bacterial morphogenesis.',
    email: 'rsrini@niser.ac.in',
    email_secondary: 'rsrini@niser.ac.in',
    phone: '+91 674 249 4000',
    address_line1: 'National Institute of Science Education and Research (NISER)',
    address_line2: 'School of Biological Sciences',
    address_line3: 'PO Bhimpur-Padanpur, Via Jatni, Khurda 752050, Odisha, India',
    lab_building: 'SBS Building, NISER Campus',
    transit_info: 'Accessible via Khurda Road Junction (4 km) and Biju Patnaik International Airport, Bhubaneswar (25 km).',
    twitter: 'https://twitter.com/NISERer',
    linkedin: 'https://linkedin.com/school/niser-bhubaneswar',
    github: 'https://github.com/TheONE393/ABCD',
    partners: [
      { name: 'National Institute of Science Education and Research', label: 'NISER Bhubaneswar', icon: 'niser' },
      { name: 'Department of Atomic Energy (DAE)', label: 'DAE India', icon: 'dae' },
      { name: 'Department of Biotechnology (DBT)', label: 'DBT India', icon: 'dbt' },
      { name: 'Science and Engineering Research Board', label: 'SERB India', icon: 'serb' },
      { name: 'Wellcome Trust / DBT India Alliance', label: 'India Alliance', icon: 'alliance' },
      { name: 'Council of Scientific & Industrial Research', label: 'CSIR India', icon: 'csir' },
    ],
  },
};

// ============================================================================
// ANTI-BAN & PERFORMANCE CACHING SYSTEM
// ============================================================================
// In Astro, multiple components and pages query the same sheets concurrently.
// Caching and in-flight request deduplication ensure that Google's servers are
// contacted AT MOST ONCE per sheet tab every 5 minutes, preventing rate-limiting
// (HTTP 429) or bot detection bans.
const isDev = Boolean(envObj.DEV);
// In development, cache for only 5 seconds (to deduplicate concurrent calls during a single page render)
// so that whenever you refresh after updating Google Sheets (~10s for Google to publish), it pulls fresh data!
const CACHE_TTL_MS = isDev ? 5 * 1000 : 15 * 1000;
const MEMORY_CACHE = new Map();
const IN_FLIGHT_PROMISES = new Map();

// Safe disk cache (persists between production builds in Node environment)
let cacheFilePath;
try {
  const cacheDir = path.resolve('.cache');
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }
  cacheFilePath = path.join(cacheDir, 'sheet_cache.json');
  // Never load stale disk cache in development
  if (!isDev && fs.existsSync(cacheFilePath)) {
    const raw = fs.readFileSync(cacheFilePath, 'utf-8');
    const parsed = JSON.parse(raw);
    for (const [k, v] of Object.entries(parsed)) {
      if (v && v.data) {
        MEMORY_CACHE.set(k, v);
      }
    }
  }
} catch (e) {
  // Non-fatal if fs is unavailable
}

/**
 * Reads local static JSON backup file if Google Sheets API/CSV is unreachable.
 */
export function getLocalJsonData(type) {
  if (!fs || !path) return null;
  try {
    const mapping = {
      publications: 'publications.json',
      team: 'team.json',
      alumni: 'alumni.json',
      news: 'news.json',
      research: 'research.json',
      settings: 'settings.json',
      homepage: 'homepage.json',
      photos: 'team_photos.json',
      team_photos: 'team_photos.json',
    };
    const filename = mapping[type] || `${type}.json`;
    const dataPath = path.resolve('src/data', filename);
    if (fs.existsSync(dataPath)) {
      const raw = fs.readFileSync(dataPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) return parsed;
    }
  } catch (e) {}
  return null;
}

function persistDiskCache() {
  // Never write to disk in dev mode to prevent Vite HMR watcher from triggering automatic page reloads
  if (isDev || !fs || !cacheFilePath) return;
  try {
    const obj = {};
    for (const [k, v] of MEMORY_CACHE.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(cacheFilePath, JSON.stringify(obj, null, 2), 'utf-8');
  } catch (e) {}
}

/**
 * Fetches, parses, and sorts data from a published Google Sheet CSV URL.
 * Falls back safely to cached/structured mock data if URL is absent or inaccessible.
 */
export async function fetchSheetData(url, type) {
  // If no URL or placeholder, immediately return polished fallback data
  if (!url || typeof url !== 'string' || url.includes('PLACEHOLDER_') || url.includes('YOUR_')) {
    return FALLBACK_DATA[type] || [];
  }

  // 1. Return valid cached data if within TTL
  const cached = MEMORY_CACHE.get(url);
  const now = Date.now();
  if (cached && (now - cached.timestamp < CACHE_TTL_MS)) {
    return cached.data;
  }

  // 2. Request deduplication: if already in-flight, await the same promise
  if (IN_FLIGHT_PROMISES.has(url)) {
    return IN_FLIGHT_PROMISES.get(url);
  }

  const fetchPromise = (async () => {
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        headers: {
          'Accept': 'text/csv, text/plain, */*',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache',
        },
      });

      if (!response.ok) {
        console.warn(
          `[fetchSheetData] Status ${response.status} fetching "${type}". Using cached/fallback data.`
        );
        return cached?.data || getLocalJsonData(type) || FALLBACK_DATA[type] || [];
      }

      const csvText = await response.text();

      // Guard against Google returning an HTML error/captcha/TOS block
      if (csvText.startsWith('<!DOCTYPE html') || csvText.includes('<html')) {
        console.warn(
          `[fetchSheetData] Google returned an HTML page instead of CSV for "${type}". Using cached/fallback data.`
        );
        return cached?.data || getLocalJsonData(type) || FALLBACK_DATA[type] || [];
      }

      const rawRows = parseCSV(csvText);

      if (rawRows.length === 0) {
        console.warn(`[fetchSheetData] CSV for "${type}" returned 0 data rows. Using fallback data.`);
        return cached?.data || getLocalJsonData(type) || FALLBACK_DATA[type] || [];
      }

      // Check expected columns to ensure Google didn't silently fall back to the first sheet
      const expectedCols = {
        team: ['name', 'role'],
        alumni: ['name', 'role'],
        publications: ['title', 'authors'],
        research: ['title'],
        news: ['title', 'date'],
        settings: ['lab_name', 'institution'],
        photos: ['photo_url', 'url', 'image_url', 'link', 'title'],
        homepage: ['key', 'title', 'section', 'value', 'hero_title', 'type'],
      };

      if (rawRows.length > 0 && expectedCols[type]) {
        const rowKeys = Object.keys(rawRows[0]);
        const matches = expectedCols[type].some((col) => rowKeys.includes(col));
        if (!matches) {
          if (type !== 'alumni' && type !== 'photos' && type !== 'homepage') {
            console.warn(`[fetchSheetData] CSV for "${type}" returned headers [${rowKeys.join(', ')}], missing expected [${expectedCols[type].join(', ')}]. Sheet tab likely does not exist.`);
          }
          return (type === 'alumni' || type === 'photos' || type === 'homepage') ? [] : (cached?.data || getLocalJsonData(type) || FALLBACK_DATA[type] || []);
        }
      }

      const typedItems = rawRows.map((row) => transformRow(row, type));

      // Filter out empty rows (e.g. blank row 11 in Google Sheets)
      const validItems = typedItems.filter((item) => {
        if (!item || typeof item !== 'object') return false;
        if (type === 'team' || type === 'alumni') return Boolean(item.name && item.name.trim().length > 0);
        if (type === 'publications' || type === 'research') return Boolean(item.title && item.title.trim().length > 0);
        if (type === 'news') return Boolean(item.title && item.title.trim().length > 0);
        if (type === 'photos') return Boolean(item.url && item.url.trim().length > 0);
        return true;
      });

      const sorted = sortItems(validItems, type);

      // Store in memory and persist
      MEMORY_CACHE.set(url, { timestamp: Date.now(), data: sorted });
      persistDiskCache();

      return sorted;
    } catch (error) {
      console.warn(
        `[fetchSheetData] Network error fetching "${type}". Using cached/fallback data:`,
        error?.message || error
      );
      return cached?.data || getLocalJsonData(type) || FALLBACK_DATA[type] || [];
    } finally {
      IN_FLIGHT_PROMISES.delete(url);
    }
  })();

  IN_FLIGHT_PROMISES.set(url, fetchPromise);
  return fetchPromise;
}

/**
 * Scans local folders for member photos and matches them to team members.
 */
export function getLocalMemberFiles() {
  if (!fs || !path) return [];
  const candidateDirs = [
    { dir: path.resolve('public/images/member-pics'), prefix: '/images/member-pics/' },
    { dir: path.resolve('public/images/member_pics'), prefix: '/images/member_pics/' },
    { dir: path.resolve('public/member-pics'), prefix: '/member-pics/' },
    { dir: path.resolve('public/member_pics'), prefix: '/member_pics/' },
  ];

  const found = [];
  const seenFiles = new Set();
  for (const { dir, prefix } of candidateDirs) {
    try {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          if (/\.(jpe?g|png|webp|avif|gif)$/i.test(file) && !seenFiles.has(file.toLowerCase())) {
            seenFiles.add(file.toLowerCase());
            let version = '';
            try {
              const stat = fs.statSync(path.join(dir, file));
              version = `?v=${Math.floor(stat.mtimeMs)}`;
            } catch (e) {}
            found.push({
              file,
              stem: path.parse(file).name.toLowerCase().replace(/[\s_-]+/g, ''),
              url: `${prefix}${file}${version}`,
            });
          }
        }
      }
    } catch (e) {}
  }
  return found;
}

export function enrichTeamWithLocalPhotos(members) {
  if (!Array.isArray(members) || members.length === 0) return members;
  const localFiles = getLocalMemberFiles();
  if (localFiles.length === 0) return members;

  const usedFileStems = new Set();

  return members.map((member) => {
    const isPi = member.category === 'pi';
    const nameClean = (member.name || '')
      .replace(/^(Dr\.|Prof\.|Mr\.|Ms\.|Mrs\.)\s+/i, '')
      .replace(/\(.*?\)/g, '')
      .trim()
      .toLowerCase();

    const nameCompact = nameClean.replace(/[\s_-]+/g, '');
    const nameParts = nameClean.split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || '';
    const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : '';

    let matched = null;

    if (isPi) {
      // 1. Dedicated PI filenames
      matched = localFiles.find(
        (f) =>
          !usedFileStems.has(f.stem) &&
          (f.stem === 'pi' ||
            f.stem === 'piphoto' ||
            f.stem === 'srini' ||
            f.stem === 'ramanujam' ||
            f.stem === 'srinivasan' ||
            f.stem.includes('drramanujam'))
      );
    }

    if (!matched) {
      // 2. Exact compact full name match (e.g. 'piyushranjan' matches 'Piyush Ranjan')
      matched = localFiles.find((f) => !usedFileStems.has(f.stem) && f.stem === nameCompact);
    }

    if (!matched && firstName.length >= 3 && lastName.length >= 3) {
      // 3. Combined first + last name match (e.g. 'vaishnavipawar' matches 'Vaishnavi Kamlesh Pawar')
      const firstLast = firstName + lastName;
      matched = localFiles.find(
        (f) =>
          !usedFileStems.has(f.stem) &&
          (f.stem === firstLast ||
            (f.stem.includes(firstName) && f.stem.includes(lastName)))
      );
    }

    if (!matched && nameParts.length === 1 && firstName.length >= 4) {
      // 4. Exact single-name match (e.g. single-name 'Vaishnavi' matching 'vaishnavi-pawar.jpg' or 'vaishnavi.jpg')
      matched = localFiles.find(
        (f) => !usedFileStems.has(f.stem) && (f.stem === firstName || f.stem.startsWith(firstName))
      );
    }

    // Never match by last name alone (e.g. 'ranjan') because multiple members can share surnames!

    if (matched) {
      usedFileStems.add(matched.stem);
      // Keep sheet photo if provided, otherwise use matched local file
      return { ...member, photo_url: member.photo_url || matched.url };
    }

    return member;
  });
}

export function getLocalPiPhoto() {
  const localFiles = getLocalMemberFiles();
  const matched = localFiles.find(
    (f) =>
      f.stem === 'pi' ||
      f.stem === 'piphoto' ||
      f.stem === 'srini' ||
      f.stem === 'ramanujam' ||
      f.stem === 'srinivasan' ||
      f.stem.includes('drramanujam')
  );
  return matched ? matched.url : '';
}

export function getLocalGalleryPhotos() {
  if (!fs || !path) return [];
  const candidateDirs = [
    { dir: path.resolve('public/images/gallery'), prefix: '/images/gallery/' },
    { dir: path.resolve('public/gallery'), prefix: '/gallery/' },
  ];

  const slides = [];
  const seenFiles = new Set();
  for (const { dir, prefix } of candidateDirs) {
    try {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        const imageFiles = files
          .filter((f) => /\.(jpe?g|png|webp|avif)$/i.test(f))
          .filter((f) => !/^(team|group|team-photo|group-photo)\./i.test(f))
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

        imageFiles.forEach((file, index) => {
          if (!seenFiles.has(file.toLowerCase())) {
            seenFiles.add(file.toLowerCase());
            const rawName = path.parse(file).name.replace(/[-_]+/g, ' ');
            const title = rawName.charAt(0).toUpperCase() + rawName.slice(1);
            let version = '';
            try {
              const stat = fs.statSync(path.join(dir, file));
              version = `?v=${Math.floor(stat.mtimeMs)}`;
            } catch (e) {}
            slides.push({
              url: `${prefix}${file}${version}`,
              title: title || 'The ABCD Laboratory',
              subtitle: 'School of Biological Sciences • NISER Bhubaneswar',
              order: index + 1,
            });
          }
        });
      }
    } catch (e) {}
  }
  return slides;
}

export function getLocalHeroImage() {
  if (!fs || !path) return '';
  const dir = path.resolve('public/images');
  const heroNames = ['hero-img', 'hero-image', 'hero_img', 'hero_image', 'hero'];
  try {
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir);
      for (const name of heroNames) {
        const match = files.find((f) => {
          const parsed = path.parse(f);
          return parsed.name.toLowerCase() === name && /\.(jpe?g|png|webp|avif)$/i.test(parsed.ext);
        });
        if (match) {
          let version = '';
          try {
            const stat = fs.statSync(path.join(dir, match));
            version = `?v=${Math.floor(stat.mtimeMs)}`;
          } catch (e) {}
          return `/images/${encodeURIComponent(match)}${version}`;
        }
      }
    }
  } catch (e) {}
  return '';
}

export function getLocalHomepageTeamPhoto() {
  if (!fs || !path) return '';
  const searchCandidates = [
    { dir: path.resolve('public/images/gallery'), prefix: '/images/gallery/' },
    { dir: path.resolve('public/images'), prefix: '/images/' },
  ];

  const teamNames = ['team', 'group', 'team-photo', 'group-photo', 'team_photo', 'group_photo', 'cohort', 'home-team-photo'];
  for (const { dir, prefix } of searchCandidates) {
    try {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        for (const name of teamNames) {
          const match = files.find((f) => {
            const parsed = path.parse(f);
            return parsed.name.toLowerCase() === name && /\.(jpe?g|png|webp|avif)$/i.test(parsed.ext);
          });
          if (match) {
            let version = '';
            try {
              const stat = fs.statSync(path.join(dir, match));
              version = `?v=${Math.floor(stat.mtimeMs)}`;
            } catch (e) {}
            return `${prefix}${match}${version}`;
          }
        }
      }
    } catch (e) {}
  }
  return '';
}

export async function fetchTeam(customUrl = SHEET_URLS.team) {
  let data = await fetchSheetData(customUrl, 'team');
  if (!Array.isArray(data) || data.length === 0) {
    data = [...FALLBACK_DATA.team];
  } else {
    data = [...data];
  }

  // Also check if user has created a dedicated 'Alumni' tab in Google Sheets
  try {
    if (SHEET_URLS.alumni) {
      const alumniData = await fetchSheetData(SHEET_URLS.alumni, 'alumni');
      if (Array.isArray(alumniData) && alumniData.length > 0) {
        const existingNames = new Set(data.map((m) => m.name.toLowerCase().trim()));
        for (const alum of alumniData) {
          if (alum.name && !existingNames.has(alum.name.toLowerCase().trim())) {
            data.push(alum);
          }
        }
      }
    }
  } catch (e) {
    // Non-fatal if alumni sheet tab is absent
  }

  // Enrich with any offline photos dropped into public/images/member-pics/
  return enrichTeamWithLocalPhotos(data);
}

let LOCAL_CSV_CACHE = null;

/**
 * Dynamically derives publications directly from a local Google Scholar extracted CSV file
 * (e.g. PUBLICATIONS_GOOGLE_SHEET.csv or publications_google_sheet.csv).
 * Automatically re-reads when the file is modified on disk.
 */
export function getLocalCsvPublications() {
  if (!nodeFs || !nodePath) return null;

  const candidateNames = [
    'PUBLICATIONS_GOOGLE_SHEET.csv',
    'publications_google_sheet.csv',
    'public/PUBLICATIONS_GOOGLE_SHEET.csv',
    'public/publications_google_sheet.csv',
  ];

  for (const name of candidateNames) {
    try {
      const filePath = nodePath.resolve(name);
      if (nodeFs.existsSync(filePath)) {
        const stats = nodeFs.statSync(filePath);
        if (
          LOCAL_CSV_CACHE &&
          LOCAL_CSV_CACHE.filePath === filePath &&
          LOCAL_CSV_CACHE.mtimeMs === stats.mtimeMs
        ) {
          return LOCAL_CSV_CACHE.data;
        }

        const content = nodeFs.readFileSync(filePath, 'utf-8');
        const rawRows = parseCSV(content);
        if (rawRows.length > 0) {
          const typed = rawRows.map((r) => transformRow(r, 'publications'));
          const valid = typed.filter(
            (item) => item && item.title && item.title.trim().length > 0
          );
          if (valid.length > 0) {
            const sorted = sortItems(valid, 'publications');
            LOCAL_CSV_CACHE = {
              filePath,
              mtimeMs: stats.mtimeMs,
              data: sorted,
            };
            return sorted;
          }
        }
      }
    } catch (e) {
      console.warn(`[fetchSheetData] Error reading local publications CSV from "${name}":`, e?.message || e);
    }
  }

  return null;
}

export async function fetchPublications(customUrl = SHEET_URLS.publications) {
  // 1. Live Google Sheets tab query FIRST (or customUrl if provided)
  const sheetData = await fetchSheetData(customUrl, 'publications');
  if (sheetData && sheetData.length > 0) {
    return sheetData;
  }

  // 2. Fallback to local publications CSV (PUBLICATIONS_GOOGLE_SHEET.csv) if sheet is unreachable/offline
  const localPubs = getLocalCsvPublications();
  if (localPubs && localPubs.length > 0) {
    return localPubs;
  }

  // 3. Safe fallback data
  return FALLBACK_DATA.publications;
}

export function getLocalProjectImages() {
  if (!fs || !path) return [];
  const candidateDirs = [
    { dir: path.resolve('public/images/project images'), prefix: '/images/project%20images/' },
    { dir: path.resolve('public/images/project-images'), prefix: '/images/project-images/' },
    { dir: path.resolve('public/images/project_images'), prefix: '/images/project_images/' },
    { dir: path.resolve('public/images/project_pics'), prefix: '/images/project_pics/' },
  ];

  const found = [];
  const seenFiles = new Set();
  for (const { dir, prefix } of candidateDirs) {
    try {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          if (/\.(jpe?g|png|webp|avif|gif)$/i.test(file) && !seenFiles.has(file.toLowerCase())) {
            seenFiles.add(file.toLowerCase());
            let version = '';
            try {
              const stat = fs.statSync(path.join(dir, file));
              version = `?v=${Math.floor(stat.mtimeMs)}`;
            } catch (e) {}
            const rawName = path.parse(file).name;
            found.push({
              file,
              stem: rawName.toLowerCase().replace(/[^a-z0-9]/g, ''),
              url: `${prefix}${encodeURIComponent(file)}${version}`,
            });
          }
        }
      }
    } catch (e) {}
  }
  return found;
}

export async function fetchProjectPics(customUrl = SHEET_URLS.project_pics) {
  try {
    const pics = await fetchSheetData(customUrl, 'photos');
    if (Array.isArray(pics) && pics.length > 0) {
      return pics.filter((p) => p && p.url && p.url.trim().length > 0);
    }
  } catch (e) {
    // Non-fatal if project_pics tab is absent
  }
  return [];
}

function enrichResearchWithImages(topics, projectPics = []) {
  if (!Array.isArray(topics) || topics.length === 0) return topics;
  const localFiles = getLocalProjectImages();
  const usedLocalStems = new Set();

  return topics.map((topic, idx) => {
    const orderNum = parseInt(topic.order, 10) || idx + 1;
    const idCompact = String(topic.id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const haystackCompact = `${topic.id || ''} ${topic.title || ''} ${(topic.tags || []).join(' ')}`
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

    // 1. Prefer matching local image inside public/images/project images/
    let matchedLocal = localFiles.find(
      (f) => !usedLocalStems.has(f.stem) && f.stem && f.stem === idCompact
    );
    if (!matchedLocal) {
      matchedLocal = localFiles.find(
        (f) => !usedLocalStems.has(f.stem) && /^\d+$/.test(f.stem) && parseInt(f.stem, 10) === orderNum
      );
    }
    if (!matchedLocal) {
      matchedLocal = localFiles.find(
        (f) => !usedLocalStems.has(f.stem) && f.stem.length >= 4 && haystackCompact.includes(f.stem)
      );
    }

    if (matchedLocal) {
      usedLocalStems.add(matchedLocal.stem);
      return { ...topic, image_url: matchedLocal.url };
    }

    // 2. Otherwise keep explicit image_url from the Research sheet tab
    if (topic.image_url && topic.image_url.trim().length > 0) {
      return topic;
    }

    // 3. Otherwise fall back to the project_pics Google Sheet tab (match by order)
    const matchedPic = projectPics.find((p) => parseInt(p.order, 10) === orderNum);
    if (matchedPic && matchedPic.url) {
      return { ...topic, image_url: matchedPic.url };
    }

    return topic;
  });
}

export async function fetchResearch(customUrl = SHEET_URLS.research) {
  const [data, projectPics] = await Promise.all([
    fetchSheetData(customUrl, 'research'),
    fetchProjectPics(),
  ]);

  const baseTopics = Array.isArray(data) && data.length > 0
    ? data
    : (getLocalJsonData('research') || FALLBACK_DATA.research);

  return enrichResearchWithImages(baseTopics, projectPics);
}

export async function fetchNews(customUrl = SHEET_URLS.news) {
  const data = await fetchSheetData(customUrl, 'news');
  return data.length > 0 ? data : FALLBACK_DATA.news;
}

export async function fetchSettings(customUrl = SHEET_URLS.settings) {
  // Return settings object
  if (!customUrl) return FALLBACK_DATA.settings;
  const rows = await fetchSheetData(customUrl, 'settings');
  if (!rows) return FALLBACK_DATA.settings;
  if (!Array.isArray(rows)) return { ...FALLBACK_DATA.settings, ...rows };
  if (rows.length === 0) return FALLBACK_DATA.settings;

  // If sheet provides key-value rows:
  const settingsObj = { ...FALLBACK_DATA.settings };
  rows.forEach((r) => {
    if (r.key && r.value !== undefined) {
      settingsObj[r.key] = r.value;
    } else if (typeof r === 'object') {
      // Or if it was a single horizontal row with column headers
      Object.assign(settingsObj, r);
    }
  });
  return settingsObj;
}

/**
 * Fetches team banner / gallery photos from a dedicated sheet tab
 * (e.g. 'Team Photos', 'Photos', or 'Gallery').
 * Supports direct links and Google Drive links.
 * Falls back to settings sheet (team_photos / team_gallery) if tab is not found.
 */
export async function fetchTeamPhotos() {
  // 1. Check local gallery folder first (public/images/gallery or public/gallery)
  const localGallery = getLocalGalleryPhotos();
  if (localGallery && localGallery.length > 0) {
    return localGallery;
  }

  const possibleTabs = ['Team Photos', 'Photos', 'Gallery'];
  for (const tabName of possibleTabs) {
    try {
      const csvUrl = getSheetCsvUrl(tabName);
      if (csvUrl) {
        const photos = await fetchSheetData(csvUrl, 'photos');
        if (Array.isArray(photos) && photos.length > 0) {
          const valid = photos.filter((p) => p && p.url && p.url.trim().length > 0);
          if (valid.length > 0) {
            return valid;
          }
        }
      }
    } catch (e) {
      // Continue to next tab candidate
    }
  }

  // Fallback: check settings sheet for team_photos / team_gallery / team_banner_images
  try {
    const settings = await fetchSettings();
    const rawPhotos = settings.team_photos || settings.team_gallery || settings.team_banner_images || '';
    if (rawPhotos) {
      const parsed = rawPhotos
        .split(/[\n,;]+/)
        .map((u) => formatDriveUrl(u))
        .filter(Boolean);
      if (parsed.length > 0) {
        return parsed.map((imgUrl, idx) => ({
          url: imgUrl,
          title: 'The ABCD Laboratory',
          subtitle: `NISER Bhubaneswar, India (Photo ${idx + 1})`,
          order: idx + 1,
        }));
      }
    }
  } catch (e) {}

  return [];
}

/**
 * Fetches homepage configuration from a dedicated 'Homepage' or 'Home' sheet tab.
 * Supports:
 * 1. Key-Value pairs (key, value)
 * 2. Dedicated research block rows (section=research, category=research, or type=research)
 * 3. Numbered research keys (research_1_title, research_1_description, research_1_image, etc.)
 * 4. Automatic Google Drive URL formatting for all images
 */
export async function fetchHomepage() {
  const possibleTabs = ['Homepage', 'Home'];
  let rawRows = [];

  for (const tabName of possibleTabs) {
    try {
      const csvUrl = getSheetCsvUrl(tabName);
      if (csvUrl) {
        const rows = await fetchSheetData(csvUrl, 'homepage');
        if (Array.isArray(rows) && rows.length > 0) {
          rawRows = rows;
          break;
        }
      }
    } catch (e) {}
  }

  // Polished default ABCD Lab homepage data
  const homeData = {
    hero_title: 'The ABCD Lab',
    hero_subtitle: 'National Institute of Science Education and Research (NISER), India',
    hero_image: '/images/hero-img.png',

    cta1_title: 'Explore Our\nResearch Topics',
    cta1_btn_text: 'Our Research',
    cta1_btn_link: '/research',

    cta2_text: 'Join us as we push the boundaries of microbial swarm intelligence and synthetic biology, driving towards a more sustainable and bio-based future',
    cta2_btn_text: 'Contact Us',
    cta2_btn_link: '/contact',

    research_title: 'Our Research',
    research_blocks: [],

    publications_title: 'Publication',
    publications_count: 3,

    team_title: 'Our Team',
    team_photo: '/images/home-team-photo.jpeg',
    team_pi_photo: '/images/member_pics/pi.jpg',
    team_pi_name: 'Dr. Ramanujam Srinivasan (Srini)',
    team_pi_role: 'Principal Investigator',
    team_pi_subrole: 'Associate Professor, SBS, NISER',

    news_title: 'Stay up to date with #ABCD Lab\nOur latest news',
  };

  if (!rawRows || rawRows.length === 0) {
    return homeData;
  }

  // Parse rows
  rawRows.forEach((r) => {
    if (!r || typeof r !== 'object') return;

    if (r.key && r.value !== undefined) {
      const key = r.key.trim().toLowerCase();
      let val = r.value.trim();
      if (key.includes('image') || key.includes('photo') || key.includes('url')) {
        val = formatDriveUrl(val);
      }
      homeData[key] = val;
    } else if (
      r.section?.toLowerCase() === 'research' ||
      r.type?.toLowerCase() === 'research' ||
      r.category?.toLowerCase() === 'research'
    ) {
      // Row represents a specific research block
      homeData.research_blocks.push({
        title: r.title || '',
        description: r.description || r.summary || r.short_summary || '',
        image: formatDriveUrl(r.image_url || r.image || r.photo_url || ''),
        link: r.link || r.url || '/research',
        order: parseInt(r.order, 10) || homeData.research_blocks.length + 1,
      });
    }
  });

  // Check for numbered research keys: research_1_title, research_2_title, etc.
  for (let i = 1; i <= 20; i++) {
    const title = homeData[`research_${i}_title`] || homeData[`research${i}_title`];
    if (title) {
      const desc =
        homeData[`research_${i}_desc`] ||
        homeData[`research_${i}_description`] ||
        homeData[`research_${i}_summary`] ||
        homeData[`research${i}_desc`] ||
        homeData[`research${i}_description`] ||
        '';
      const img = formatDriveUrl(
        homeData[`research_${i}_image`] ||
        homeData[`research_${i}_photo`] ||
        homeData[`research_${i}_image_url`] ||
        homeData[`research${i}_image`] ||
        ''
      );
      const link =
        homeData[`research_${i}_link`] ||
        homeData[`research_${i}_url`] ||
        homeData[`research${i}_link`] ||
        '/research';

      homeData.research_blocks.push({
        title,
        description: desc,
        image: img,
        link,
        order: i,
      });
    }
  }

  // Accept sheet key alias 'home_team_photo' for 'team_photo'
  if (homeData.home_team_photo && (!homeData.team_photo || homeData.team_photo === '/images/home-team-photo.jpeg')) {
    homeData.team_photo = homeData.home_team_photo;
  }

  // Sort research blocks if any were parsed
  if (homeData.research_blocks.length > 0) {
    homeData.research_blocks.sort((a, b) => (a.order || 99) - (b.order || 99));
  }

  return homeData;
}

export default fetchSheetData;
