import type { RoomId } from './level';

export const SAFE_CODE = '0419';

interface DocumentDefinition {
  title: string;
  date: string;
  room: RoomId;
  paragraphs: readonly string[];
  clue: string;
}

export const DOCUMENTS = {
  doc_01_handover: {
    title: '夜班交接单',
    date: '1998.12.18',
    room: 'R01',
    paragraphs: [
      '陈屿，B2 的撤离卷帘门走两道联锁。先到东侧备用冷机配电室恢复供电，再用主管的红色离场卡刷门。缺哪一样，门都抬不起来。',
      '备用主保险丝锁在 R03 档案与值班室的密码箱里。今晚要搬动的异常样本记在值班台白板上，A 区那一栏我用红笔圈好了。',
      '东侧墙上的应急防暴枪柜也走主电控。恢复供电后，等柜门指示灯变绿再开；钥匙打不开电锁。',
    ],
    clue: '撤离需要配电与红卡。保险丝在 R03，R01 枪柜通电后解锁。',
  },
  doc_02_memo: {
    title: '撕剩半截的备忘录',
    date: '1998.12.18',
    room: 'R03',
    paragraphs: [
      '箱子换四位数了。把本月两条异常样本的编号接起来，先抄接待厅白板上 A 区圈出的两位，再抄档案室冷柜 B 柜牌上的两位。',
      '前面的零留着。B 柜牌别拆，我刚把结霜刮掉，拿台灯照一下就看得见。',
    ],
    clue: 'A 区 04 在前，B 柜 19 在后。',
  },
  doc_03_firstaid: {
    title: '实习生留下的急救便签',
    date: '1998.12.18',
    room: 'R04',
    paragraphs: [
      '绿草药可以直接处理伤口。两株绿草一起捣碎，药效更强。红草药单用没效果，和绿草混在一起能把伤治透，接下来一小会儿挨打也轻些。',
      '它们头部晃得厉害。先打膝盖让它们跪下，再贴墙过去。我把最后一株绿草压在桌角，出去前记得拿。',
    ],
    clue: '双绿恢复 80 HP，红绿恢复 100 HP 并减伤 15 秒。需要绕行时先让敌人跪地。',
  },
  doc_04_lockdown: {
    title: '自愿封锁令副本（未发出）',
    date: '1998.12.18，停电前 10 分钟',
    room: 'R06',
    paragraphs: [
      '地面监测未见外部泄漏。B2 换气回路的取样确认感染已经进入本层。我的体温从刚才开始急降，右手每隔几分钟就抽搐一次。',
      '十分钟后由我亲手拉下主闸，拆走在位保险丝，从内部反锁 B2。红色离场卡随身保留。封锁范围包括本人和夜班全体人员。',
      '等不到地面签发了。今晚谁也不能把感染带上去。撤离闸门停运的责任由我承担。',
    ],
    clue: '主管主动断电并反锁 B2，防止感染扩散到地面。',
  },
} as const satisfies Record<string, DocumentDefinition>;

export type DocumentId = keyof typeof DOCUMENTS;
