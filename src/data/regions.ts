import type { RegionConfig, RegionId } from '../types';

export const REGIONS: RegionConfig[] = [
  {
    id: 'CN',
    nameZh: 'VCT CN 赛区',
    nameEn: 'VCT China',
    shortName: 'CN',
    themeColor: '#FF4655',
    accentColor: '#FF8A95',
    internationalSlots: 2,
    description: '高强度拼枪节奏与极致突破体系见长的中国赛区。',
  },
  {
    id: 'Pacific',
    nameZh: 'VCT 太平洋赛区',
    nameEn: 'VCT Pacific',
    shortName: 'APAC',
    themeColor: '#00E5CC',
    accentColor: '#7FFFD4',
    internationalSlots: 2,
    description: '以灵动双决斗爆弹、快节奏协同与创造力著称的亚太赛区。',
  },
  {
    id: 'Americas',
    nameZh: 'VCT 美洲赛区',
    nameEn: 'VCT Americas',
    shortName: 'AMER',
    themeColor: '#F59E0B',
    accentColor: '#FCD34D',
    internationalSlots: 2,
    description: '兼具个人明星火力与严密默认控图纪律的北美/拉美赛区。',
  },
  {
    id: 'EMEA',
    nameZh: 'VCT 欧洲中东非洲赛区',
    nameEn: 'VCT EMEA',
    shortName: 'EMEA',
    themeColor: '#6366F1',
    accentColor: '#A5B4FC',
    internationalSlots: 2,
    description: '擅长深度战术博弈、双控/双先锋道具协同与慢摸转点的欧非赛区。',
  },
];

export const REGIONS_BY_ID: Record<RegionId, RegionConfig> = REGIONS.reduce(
  (acc, region) => {
    acc[region.id] = region;
    return acc;
  },
  {} as Record<RegionId, RegionConfig>,
);

export const REGION_IDS: RegionId[] = ['CN', 'Pacific', 'Americas', 'EMEA'];
