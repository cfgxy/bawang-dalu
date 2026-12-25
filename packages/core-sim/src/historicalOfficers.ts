import type { Officer, OfficerArchetype, TroopType } from './types.js';

export interface HistoricalOfficer { id: string; name: string; courtesyName?: string | null; archetype: OfficerArchetype; bio: string; troopType: TroopType; attributes: readonly [number, number, number, number, number, number]; availableFromYear: number; compatibility: number; discoveryCityId: string | null; nativePlace: string; sourceRef: string; tacticIds: string[]; }

export const historicalRosterV2: readonly HistoricalOfficer[] = [
  {
    "archetype": "ruler",
    "attributes": [
      72,
      91,
      94,
      86,
      92,
      96
    ],
    "availableFromYear": 200,
    "bio": "字孟德，沛国谯县人。建安五年与袁绍决战官渡，力排怯议而奇袭乌巢焚粮，遂成统一北方之基。史称其揽申商法术，该韩白奇策，虽临戎犹手不舍书；陈寿评为非常之人、超世之杰，唯性颇猜忌，晚岁多诛戮。",
    "compatibility": 25,
    "courtesyName": "孟德",
    "discoveryCityId": null,
    "id": "officer-001",
    "name": "曹操",
    "nativePlace": "沛国谯县",
    "sourceRef": "《三国志·魏书·武帝纪》",
    "tacticIds": [
      "tactic-fire",
      "tactic-ambush",
      "tactic-feint",
      "tactic-rally",
      "tactic-disrupt"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "commander",
    "attributes": [
      90,
      64,
      85,
      88,
      56,
      77
    ],
    "availableFromYear": 200,
    "bio": "字元让，沛国谯县人。少以刚烈著，年十四诛辱师者。征吕布为流矢伤左目，军中号盲夏侯，正史实无拔矢啖睛之事。早岁曾断太寿水劝农济军，官渡前后镇抚后方；生平清俭，凡获赏赐悉分将士，太祖待之特亲。",
    "compatibility": 24,
    "courtesyName": "元让",
    "discoveryCityId": null,
    "id": "officer-002",
    "name": "夏侯惇",
    "nativePlace": "沛国谯县",
    "sourceRef": "《三国志·魏书·夏侯惇传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair",
      "tactic-disrupt"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "strategist",
    "attributes": [
      42,
      94,
      80,
      68,
      98,
      86
    ],
    "availableFromYear": 200,
    "bio": "字文若，颍川颍阴人。力劝奉迎天子迁许，被太祖誉为吾之子房。建安五年留守许都调度粮饷，力阻退兵，谓以十分居一之众扼其喉必将有变。陈寿赞其清秀通雅，具王佐之风；后因力阻九锡，终与曹氏志异而殁。",
    "compatibility": 38,
    "courtesyName": "文若",
    "discoveryCityId": null,
    "id": "officer-003",
    "name": "荀彧",
    "nativePlace": "颍川颍阴",
    "sourceRef": "《三国志·魏书·荀彧传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair",
      "tactic-feint"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      55,
      98,
      87,
      65,
      76,
      84
    ],
    "availableFromYear": 200,
    "bio": "字奉孝，颍川阳翟人。初北见袁绍而去，经荀彧荐于太祖，相见即叹成大业者必此人也。昔陈十胜十败坚其决战心，建安五年随征官渡，又料孙策轻而无备必死于匹夫。史评才策谋略世莫之俦，惜年三十八早逝。",
    "compatibility": 26,
    "courtesyName": "奉孝",
    "discoveryCityId": null,
    "id": "officer-004",
    "name": "郭嘉",
    "nativePlace": "颍川阳翟",
    "sourceRef": "《三国志·魏书·郭嘉传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-disrupt",
      "tactic-ambush"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      91,
      63,
      88,
      83,
      51,
      74
    ],
    "availableFromYear": 200,
    "bio": "字妙才，沛国谯县人，元让族弟。建安五年官渡之际行督军校尉，绍败后复督兖豫徐三州军粮，馈运不绝使军势复振。平生善疾行奇袭，军中誉称三日五百、六日一千，号虎步关右；惜定军山分兵救险，终为黄忠所斩。",
    "compatibility": 24,
    "courtesyName": "妙才",
    "discoveryCityId": null,
    "id": "officer-005",
    "name": "夏侯渊",
    "nativePlace": "沛国谯县",
    "sourceRef": "《三国志·魏书·夏侯渊传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-disrupt",
      "tactic-feint"
    ],
    "troopType": "archer"
  },
  {
    "archetype": "warrior",
    "attributes": [
      95,
      46,
      74,
      88,
      36,
      72
    ],
    "availableFromYear": 200,
    "bio": "字仲康，沛国谯县人。貌雄毅而力绝人，昔荒年尝曳牛尾倒行百余步易粮，淮汝盗贼咸惮之。归曹后典统宿卫，时人呼曰虎痴；建安五年从征官渡，觉常从士徐他入帐色变，立斩谋逆者，自此太祖益加亲信。",
    "compatibility": 25,
    "courtesyName": "仲康",
    "discoveryCityId": null,
    "id": "officer-006",
    "name": "许褚",
    "nativePlace": "沛国谯县",
    "sourceRef": "《三国志·魏书·许褚传》",
    "tacticIds": [
      "tactic-disrupt",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      57,
      89,
      78,
      70,
      84,
      70
    ],
    "availableFromYear": 200,
    "bio": "字仲德，东郡东阿人。初保鄄城、范与东阿三县，替曹氏守住兖州根基。建安五年袁绍驻黎阳将南渡，昱仅率七百卒守鄄城，辞益兵二千，断谓示弱则敌轻而不攻，果如所料。正史称其性刚多迕，然奇策胆略过人。",
    "compatibility": 28,
    "courtesyName": "仲德",
    "discoveryCityId": null,
    "id": "officer-007",
    "name": "程昱",
    "nativePlace": "东郡东阿",
    "sourceRef": "《三国志·魏书·程昱传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-feint",
      "tactic-disrupt"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      30,
      86,
      62,
      68,
      94,
      85
    ],
    "availableFromYear": 200,
    "bio": "字元常，颍川长社人。建安间任司隶校尉镇关中，说抚马腾、韩遂等众，令朝廷免西顾之忧。建安五年官渡相持吃紧时，遣送战马二千余匹济前线急用，太祖致书比之萧何。后位极三公，精研书艺，开楷法之先声。",
    "compatibility": 32,
    "courtesyName": "元常",
    "discoveryCityId": null,
    "id": "officer-008",
    "name": "钟繇",
    "nativePlace": "颍川长社",
    "sourceRef": "《三国志·魏书·钟繇传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rally",
      "tactic-feint"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      40,
      95,
      84,
      72,
      85,
      79
    ],
    "availableFromYear": 200,
    "bio": "字公达，颍川颍阴人，文若从子。随太祖四方征战常居谋主之席，前后画奇策十二，唯钟繇知之而未及尽录。建安五年献计声东击西，袭白马斩颜良，复劝纳许攸言烧乌巢粮。太祖每称其外愚内智，谦慎不伐善。",
    "compatibility": 30,
    "courtesyName": "公达",
    "discoveryCityId": null,
    "id": "officer-009",
    "name": "荀攸",
    "nativePlace": "颍川颍阴",
    "sourceRef": "《三国志·魏书·荀攸传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-flood",
      "tactic-fire",
      "tactic-ambush"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      87,
      70,
      90,
      94,
      58,
      80
    ],
    "availableFromYear": 200,
    "bio": "字子孝，沛国谯县人，太祖从弟。少好弓马弋猎，及任将帅则奉法严整。建安五年袁将韩荀钞断西道，仁破之鸡洛山，又协同抄烧袁军粮车，稳住官渡侧翼。日后镇江陵、守樊城屡挫劲敌，突围救牛金，军中叹为天人。",
    "compatibility": 25,
    "courtesyName": "子孝",
    "discoveryCityId": null,
    "id": "officer-010",
    "name": "曹仁",
    "nativePlace": "沛国谯县",
    "sourceRef": "《三国志·魏书·曹仁传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rally",
      "tactic-ambush"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "ruler",
    "attributes": [
      70,
      74,
      83,
      78,
      76,
      88
    ],
    "availableFromYear": 200,
    "bio": "字本初，汝南汝阳人，四世三公门第显赫。昔推反董卓盟主，继兼据冀青幽并四州，威震河北。建安五年率大军南临官渡，竟违田丰、沮授久持之策，终失乌巢辎重而败。史评其貌外宽而内忌，好谋无决，惜失良机。",
    "compatibility": 15,
    "courtesyName": "本初",
    "discoveryCityId": null,
    "id": "officer-011",
    "name": "袁绍",
    "nativePlace": "汝南汝阳",
    "sourceRef": "《三国志·魏书·袁绍传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "warrior",
    "attributes": [
      94,
      48,
      78,
      82,
      35,
      68
    ],
    "availableFromYear": 200,
    "bio": "无表字见载，正史亦未记邑里。仕袁绍为骁将，孔融尝称其勇冠三军。建安五年官渡战起，奉命攻围白马，曹操采荀攸计佯趋延津而轻兵驰救；关羽望见麾盖，单骑刺之万众之中，斩首而还，河北诸军遂大震。",
    "compatibility": 15,
    "courtesyName": null,
    "discoveryCityId": null,
    "id": "officer-012",
    "name": "颜良",
    "nativePlace": "冀州（据史约略）",
    "sourceRef": "《三国志·魏书·袁绍传》",
    "tacticIds": [
      "tactic-disrupt"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "strategist",
    "attributes": [
      50,
      91,
      79,
      64,
      90,
      65
    ],
    "availableFromYear": 200,
    "bio": "字元皓，巨鹿郡人，博览多识而性直亮。昔谏迎天子不从，继献谋以破公孙瓒。建安五年固劝久持疲敌、慎勿南决，触怒袁绍致遭系狱。及官渡败归，绍初生愧意，逢纪复进谗言遂害之，士林咸惜其奇才不遇。",
    "compatibility": 18,
    "courtesyName": "元皓",
    "discoveryCityId": null,
    "id": "officer-013",
    "name": "田丰",
    "nativePlace": "巨鹿郡",
    "sourceRef": "《三国志·魏书·袁绍传》注引《先贤行状》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-feint",
      "tactic-repair"
    ],
    "troopType": "archer"
  },
  {
    "archetype": "strategist",
    "attributes": [
      46,
      92,
      85,
      74,
      88,
      76
    ],
    "availableFromYear": 200,
    "bio": "无表字传世，广平郡人，少怀大志而善权略。袁绍得冀州辟为监军，尝议迎天子令诸侯而未纳。建安五年请缓进护乌巢粮道，皆遭弃用；战败被执，大呼为军所执而非降。太祖虽厚遇之，终因谋归袁氏而被杀。",
    "compatibility": 16,
    "courtesyName": null,
    "discoveryCityId": null,
    "id": "officer-014",
    "name": "沮授",
    "nativePlace": "广平郡",
    "sourceRef": "《三国志·魏书·袁绍传》注引《献帝传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-ambush",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "warrior",
    "attributes": [
      93,
      45,
      76,
      80,
      32,
      65
    ],
    "availableFromYear": 200,
    "bio": "无表字可考，史籍未载其里巷。与颜良并称袁氏猛将，深为河北军中所倚。建安五年白马失守后，奉命偕刘备率五六千骑追至延津南，曹操令解鞍放马，复以辎重饵敌致阵乱而掩击；正史载其殁于乱军，非关羽所斩。",
    "compatibility": 15,
    "courtesyName": null,
    "discoveryCityId": null,
    "id": "officer-015",
    "name": "文丑",
    "nativePlace": "冀州（据史约略）",
    "sourceRef": "《三国志·魏书·袁绍传》",
    "tacticIds": [
      "tactic-disrupt"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "commander",
    "attributes": [
      88,
      73,
      91,
      86,
      54,
      73
    ],
    "availableFromYear": 200,
    "bio": "字儁乂，河间鄚县人。初仕韩馥，后转归袁绍。建安五年官渡危急之际，请救乌巢不听；及淳于琼败，郭图反诬其快军败，郃惧遂偕高览烧攻橹降曹。平生善处营阵、用兵巧变而料敌地形，虽诸葛亮亦颇忌惮之。",
    "compatibility": 22,
    "courtesyName": "儁乂",
    "discoveryCityId": null,
    "id": "officer-016",
    "name": "张郃",
    "nativePlace": "河间鄚县",
    "sourceRef": "《三国志·魏书·张郃传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-feint",
      "tactic-repair"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "civil",
    "attributes": [
      56,
      78,
      76,
      86,
      81,
      66
    ],
    "availableFromYear": 200,
    "bio": "审配字正南，魏郡阴安人。初仕韩馥，后归袁绍为治中别驾，总领冀州幕府。建安五年官渡战起，留守邺城，收治许攸犯法家室，遂致攸叛归曹操。绍卒后与逢纪矫立袁尚，激成兄弟内讧。建安九年死守邺城，城破被擒，临刑正面向北，史赞烈士。",
    "compatibility": 15,
    "courtesyName": "正南",
    "discoveryCityId": null,
    "id": "officer-017",
    "name": "审配",
    "nativePlace": "魏郡阴安",
    "sourceRef": "《三国志·魏书·袁绍传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rockfall",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      84,
      56,
      80,
      81,
      42,
      62
    ],
    "availableFromYear": 200,
    "bio": "高览，史失其字与乡里，陈琳檄文或作高奂。本袁绍帐下大将，与张郃齐名。建安五年官渡战酣，郭图议攻曹营，览与郃击曹洪未克；闻乌巢既破，焚攻橹率众降曹，动摇袁军大局。演义称其封东莱侯，而正史于降曹后遂无复载。",
    "compatibility": 22,
    "courtesyName": null,
    "discoveryCityId": null,
    "id": "officer-018",
    "name": "高览",
    "nativePlace": "冀州（据史约略）",
    "sourceRef": "《三国志·魏书·袁绍传》",
    "tacticIds": [
      "tactic-disrupt",
      "tactic-repair"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "commander",
    "attributes": [
      72,
      64,
      77,
      70,
      56,
      71
    ],
    "availableFromYear": 200,
    "bio": "袁谭字显思，汝南汝阳人，大将军袁绍长子。建安初出督青州，北逐田楷、东迫孔融，尽有其境。建安五年从父战于官渡，乌巢既焚，仅与绍轻骑奔还河北。绍卒后因嗣位失和，与弟尚交兵于黎阳、邺下，尝借力曹操以自存，建安十年败亡于南皮。",
    "compatibility": 12,
    "courtesyName": "显思",
    "discoveryCityId": null,
    "id": "officer-019",
    "name": "袁谭",
    "nativePlace": "汝南汝阳",
    "sourceRef": "《后汉书·袁绍传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-disrupt"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "strategist",
    "attributes": [
      36,
      88,
      66,
      48,
      60,
      42
    ],
    "availableFromYear": 200,
    "bio": "许攸字子远，南阳人，少与袁绍、曹操相交。早岁预谋废立事败，后佐绍踞河北。建安五年官渡相持，攸献轻骑袭许之计未纳，适家属遭审配收押，遂夜奔曹营，指陈乌巢屯粮虚实，助操焚粮破敌。然其贪鄙恃功，屡直呼操小名，终被收杀。",
    "compatibility": 21,
    "courtesyName": "子远",
    "discoveryCityId": null,
    "id": "officer-020",
    "name": "许攸",
    "nativePlace": "南阳郡",
    "sourceRef": "《三国志·魏书·袁绍传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-feint",
      "tactic-fire"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "ruler",
    "attributes": [
      68,
      82,
      86,
      82,
      84,
      91
    ],
    "availableFromYear": 200,
    "bio": "孙权字仲谋，吴郡富春人，孙坚次子。少任阳羡长，性明决而善任才。建安五年春兄策遇刺骤逝，权以虚岁十九临危承业，哀恸之际赖张昭扶马巡军以安众心。曹公表为讨虏将军、领会稽太守，屯吴郡。权待昭如师，委瑜、普以兵，遂固江东。",
    "compatibility": 94,
    "courtesyName": "仲谋",
    "discoveryCityId": null,
    "id": "officer-021",
    "name": "孙权",
    "nativePlace": "吴郡富春",
    "sourceRef": "《三国志·吴书·吴主传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair",
      "tactic-flood"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "admiral",
    "attributes": [
      78,
      94,
      93,
      82,
      83,
      90
    ],
    "availableFromYear": 200,
    "bio": "周瑜字公瑾，庐江舒县人，精于音律，与孙策交契甚笃。建安三年归策，拜建威中郎将，江东称周郎。建安五年策薨，瑜自外将兵赴丧，留任中护军，与张昭共理军政，扶护幼主。后督水师破曹于赤壁，克定南郡，惜建安十五年病卒巴丘。",
    "compatibility": 95,
    "courtesyName": "公瑾",
    "discoveryCityId": null,
    "id": "officer-022",
    "name": "周瑜",
    "nativePlace": "庐江舒县",
    "sourceRef": "《三国志·吴书·周瑜传》",
    "tacticIds": [
      "tactic-fire",
      "tactic-flood",
      "tactic-rally"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "civil",
    "attributes": [
      34,
      85,
      62,
      69,
      94,
      84
    ],
    "availableFromYear": 200,
    "bio": "张昭字子布，彭城人，博通《左传》《汉书》，善隶书。汉末南渡避乱，孙策待以师友，命总督军府文武。建安五年策临终托权于昭，权悲哭不止，昭援周公、伯禽之义切谏，扶其易服巡军，江表乃安。历辅吴政，性严直，赤壁虽主降仍受尊礼。",
    "compatibility": 91,
    "courtesyName": "子布",
    "discoveryCityId": null,
    "id": "officer-023",
    "name": "张昭",
    "nativePlace": "徐州彭城",
    "sourceRef": "《三国志·吴书·张昭传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-heal",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      58,
      92,
      85,
      78,
      91,
      90
    ],
    "availableFromYear": 200,
    "bio": "鲁肃字子敬，临淮东城人，家富好施，曾指囷济周瑜以定深交。建安五年由瑜荐见孙权，合榻对饮陈说鼎足之势，劝权踞江东、图荆楚以建帝业，世称榻上策。后力排众议促成孙刘结盟破曹，代瑜统军驻江陵、移陆口，持重宽厚，深具远略。",
    "compatibility": 88,
    "courtesyName": "子敬",
    "discoveryCityId": null,
    "id": "officer-024",
    "name": "鲁肃",
    "nativePlace": "临淮东城",
    "sourceRef": "《三国志·吴书·鲁肃传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-feint",
      "tactic-flood",
      "tactic-heal"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "admiral",
    "attributes": [
      83,
      66,
      84,
      85,
      63,
      76
    ],
    "availableFromYear": 200,
    "bio": "黄盖字公覆，零陵泉陵人，少孤勤学，从孙坚起兵拜别部司马。建安五年前后随孙氏抚定江东，屡治难县，恩威兼济，山越咸服。赤壁之役，盖审曹舟首尾相接，乃献火攻并遣书诈降，乘风纵火大破曹师。正史载其焚舟奇策，并无苦肉受杖事。",
    "compatibility": 96,
    "courtesyName": "公覆",
    "discoveryCityId": null,
    "id": "officer-025",
    "name": "黄盖",
    "nativePlace": "零陵泉陵",
    "sourceRef": "《三国志·吴书·黄盖传》",
    "tacticIds": [
      "tactic-fire",
      "tactic-feint",
      "tactic-flood"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "admiral",
    "attributes": [
      80,
      74,
      87,
      86,
      68,
      82
    ],
    "availableFromYear": 200,
    "bio": "程普字德谋，右北平土垠人，容貌威毅，善计谋，从孙坚转战南北。曾任丹杨都尉，建安五年后辅孙权稳固三郡。赤壁战时与周瑜分任左右督，协力破曹，后拜裨将军、领江夏太守。初以年长轻慢瑜，及见瑜折节容下，乃叹与公瑾交如饮醇醪。",
    "compatibility": 97,
    "courtesyName": "德谋",
    "discoveryCityId": null,
    "id": "officer-026",
    "name": "程普",
    "nativePlace": "右北平土垠",
    "sourceRef": "《三国志·吴书·程普传》",
    "tacticIds": [
      "tactic-flood",
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "admiral",
    "attributes": [
      85,
      58,
      82,
      83,
      49,
      71
    ],
    "availableFromYear": 200,
    "bio": "韩当字义公，辽西令支人。以便弓马、具膂力见重于孙坚，历仕孙氏三世，数犯危难。从孙策东渡平定三郡，迁先登校尉，建安五年前后佐镇江东、讨抚山越。后随周瑜拒曹赤壁，又协吕蒙袭取南郡，复战夷陵，治军严整，列传江表虎臣。",
    "compatibility": 95,
    "courtesyName": "义公",
    "discoveryCityId": null,
    "id": "officer-027",
    "name": "韩当",
    "nativePlace": "辽西令支",
    "sourceRef": "《三国志·吴书·韩当传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-flood"
    ],
    "troopType": "archer"
  },
  {
    "archetype": "warrior",
    "attributes": [
      92,
      65,
      83,
      86,
      42,
      78
    ],
    "availableFromYear": 200,
    "bio": "太史慈字子义，东莱黄县人，猿臂善射，素以信义闻。少尝突围救北海孔融，后归刘繇，与孙策酣战神亭。繇败归策，受命建昌都尉，治海昏以御刘磐。建安五年孙权统事，以慈能制磐，遂委南方重寄。建安十一年卒，世传临终犹叹志未伸。",
    "compatibility": 90,
    "courtesyName": "子义",
    "discoveryCityId": null,
    "id": "officer-028",
    "name": "太史慈",
    "nativePlace": "东莱黄县",
    "sourceRef": "《三国志·吴书·太史慈传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-disrupt",
      "tactic-rally"
    ],
    "troopType": "archer"
  },
  {
    "archetype": "warrior",
    "attributes": [
      90,
      52,
      78,
      88,
      38,
      74
    ],
    "availableFromYear": 200,
    "bio": "周泰字幼平，九江下蔡人，与蒋钦同随孙策渡江，勇毅寡言。此前宣城突遭山贼袭营，泰奋身护权，力战被十二创，良久方苏。建安五年权承业后，泰屡历军职，从破黄祖、拒曹濡须。权曾于宴席命泰解衣，逐一指述瘢痕由来，诸将皆服。",
    "compatibility": 98,
    "courtesyName": "幼平",
    "discoveryCityId": null,
    "id": "officer-029",
    "name": "周泰",
    "nativePlace": "九江下蔡",
    "sourceRef": "《三国志·吴书·周泰传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-disrupt",
      "tactic-heal"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "admiral",
    "attributes": [
      82,
      71,
      83,
      81,
      66,
      80
    ],
    "availableFromYear": 200,
    "bio": "蒋钦字公奕，九江寿春人，早随孙策平定三郡，迁别部司马。建安五年后从孙权转战，擒会稽贼吕合、秦狼，平东冶五县。钦听权劝诫，与吕蒙并折节好学，耽悦书传，誉称国士。尝不念徐盛旧怨，反力荐其才，史赞以公灭私、清俭克己。",
    "compatibility": 93,
    "courtesyName": "公奕",
    "discoveryCityId": null,
    "id": "officer-030",
    "name": "蒋钦",
    "nativePlace": "九江寿春",
    "sourceRef": "《三国志·吴书·蒋钦传》",
    "tacticIds": [
      "tactic-flood",
      "tactic-ambush",
      "tactic-rally"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "ruler",
    "attributes": [
      48,
      74,
      72,
      78,
      84,
      86
    ],
    "availableFromYear": 200,
    "bio": "刘表字景升，山阳高平人，汉鲁恭王之后，少负清名，列党人八俊。初平元年受命刺荆州，单马入宜城，倚蒯、蔡诸族平定宗贼，跨蹈汉南，带甲十余万。建安五年官渡对峙之际，表保境观变、兴学育士，然失于果断，建安十三年病卒。",
    "compatibility": 54,
    "courtesyName": "景升",
    "discoveryCityId": null,
    "id": "officer-031",
    "name": "刘表",
    "nativePlace": "山阳高平",
    "sourceRef": "《三国志·魏书·刘表传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-heal",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      71,
      67,
      79,
      76,
      70,
      62
    ],
    "availableFromYear": 200,
    "bio": "蔡瑁字德珪，南郡襄阳人，郡中豪族，其姊归于刘表，与曹操少有旧谊。表初入荆州，瑁与蒯越共谋定乱，恃姻亲握兵权，性豪自喜。建安十三年表卒，瑁与张允迎立刘琮举州降曹，拜长水校尉、汉阳亭侯。演义谓死于赤壁，非正史所载。",
    "compatibility": 50,
    "courtesyName": "德珪",
    "discoveryCityId": null,
    "id": "officer-032",
    "name": "蔡瑁",
    "nativePlace": "南郡襄阳",
    "sourceRef": "《三国志·魏书·刘表传》注引《襄阳记》",
    "tacticIds": [
      "tactic-flood",
      "tactic-ambush",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      46,
      88,
      66,
      62,
      85,
      76
    ],
    "availableFromYear": 200,
    "bio": "字异度，南郡中庐人。初入京为大将军何进东曹掾，预见其败求出为令，遂归荆州。正史载其助刘表以“臼犯之谋”诱诛宗贼五十五人而抚其众，建安五年仍赞襄荆襄大局。后辅刘琮降魏，曹操称“不喜得荆州，喜得蒯异度”，官至光禄勋。",
    "compatibility": 50,
    "courtesyName": "异度",
    "discoveryCityId": null,
    "id": "officer-033",
    "name": "蒯越",
    "nativePlace": "南郡中庐",
    "sourceRef": "《三国志·魏书·刘表传》注引《傅子》《战略》",
    "tacticIds": [
      "tactic-feint",
      "tactic-ambush",
      "tactic-disrupt"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      84,
      65,
      86,
      92,
      58,
      76
    ],
    "availableFromYear": 200,
    "bio": "字仲业，南阳宛县人。建安五年时从刘表镇守荆北，素以忠烈自持。刘琮降曹后，聘方诣太祖，涕泣自陈不能全州，曹操赞为真忠臣。此后任江夏太守数十载，寻口击关羽、汉津攻辎重，孙权亲率重兵围城亦终不克，威震敌国而封新野侯。",
    "compatibility": 48,
    "courtesyName": "仲业",
    "discoveryCityId": null,
    "id": "officer-034",
    "name": "文聘",
    "nativePlace": "南阳宛县",
    "sourceRef": "《三国志·魏书·文聘传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-fire",
      "tactic-ambush"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "warrior",
    "attributes": [
      92,
      72,
      83,
      87,
      52,
      78
    ],
    "availableFromYear": 200,
    "bio": "字汉升，南阳人。早年为刘表麾下中郎将，建安五年之际与刘磐共守长沙攸县，后隶太守韩玄而归刘备。入蜀常先登陷阵，勇毅冠三军。建安二十四年汉中之役，忠于定军山推锋直进、金鼓振谷，一战阵斩夏侯渊，进拜征西将军。",
    "compatibility": 70,
    "courtesyName": "汉升",
    "discoveryCityId": null,
    "id": "officer-035",
    "name": "黄忠",
    "nativePlace": "南阳郡",
    "sourceRef": "《三国志·蜀书·黄忠传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-disrupt",
      "tactic-rockfall"
    ],
    "troopType": "archer"
  },
  {
    "archetype": "civil",
    "attributes": [
      34,
      83,
      52,
      54,
      89,
      80
    ],
    "availableFromYear": 200,
    "bio": "字子柔，南郡中庐人，蒯越之兄。刘表初赴荆州，单马入宜城问策，良陈仁义为本，谓民归如水就下，表誉之为“雍季之论”，与越之权谋相济，遂定江汉。建安五年佐表坐镇襄阳，外拒强邻、内辑士民，助表安辑州境十余载，时论重其德量。",
    "compatibility": 54,
    "courtesyName": "子柔",
    "discoveryCityId": null,
    "id": "officer-036",
    "name": "蒯良",
    "nativePlace": "南郡中庐",
    "sourceRef": "《三国志·魏书·刘表传》注引《战略》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair",
      "tactic-heal"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      38,
      82,
      46,
      52,
      84,
      79
    ],
    "availableFromYear": 200,
    "bio": "字机伯，山阳人。早岁依同乡荆州牧刘表，建安五年周旋于襄汉幕府之间，时刘备南寓荆州，籍常往来自托，后随其入蜀。尝奉使东吴，孙权讥以“劳事无道之君”，籍应声答“一拜一起，未足为劳”，机捷善辩，复与诸葛亮等共造《蜀科》。",
    "compatibility": 72,
    "courtesyName": "机伯",
    "discoveryCityId": null,
    "id": "officer-037",
    "name": "伊籍",
    "nativePlace": "山阳郡",
    "sourceRef": "《三国志·蜀书·伊籍传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "admiral",
    "attributes": [
      74,
      52,
      76,
      75,
      42,
      58
    ],
    "availableFromYear": 200,
    "bio": "表字与确县正史失载，长期领江夏太守为刘表东门屏障。初平间部将射杀孙坚，遂与江东结成世仇。建安四年十二月沙羡败于孙策，五年仍扼守夏口抗孙氏。正史载其性急少容，怒杀狂士祢衡，亦不善用甘宁，建安十三年终败亡于孙权之手。",
    "compatibility": 52,
    "courtesyName": null,
    "discoveryCityId": null,
    "id": "officer-038",
    "name": "黄祖",
    "nativePlace": "江夏郡（据史约略）",
    "sourceRef": "《后汉书·刘表传》及《三国志·吴书·孙破虏讨逆传》",
    "tacticIds": [
      "tactic-flood",
      "tactic-ambush",
      "tactic-rockfall"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "commander",
    "attributes": [
      90,
      62,
      82,
      78,
      44,
      70
    ],
    "availableFromYear": 200,
    "bio": "字文长，正史追书义阳人（汉末属南阳郡）。建安五年时尚未显名，后以部曲随刘备入蜀，屡立战功而擢为牙门将军。定汉中后越次受任镇守重镇，实兵诸围以合“重门”之义，十余载疆土无失。其人矜傲，尝请精兵出子午谷，终死于杨仪之手。",
    "compatibility": 71,
    "courtesyName": "文长",
    "discoveryCityId": null,
    "id": "officer-039",
    "name": "魏延",
    "nativePlace": "义阳郡",
    "sourceRef": "《三国志·蜀书·魏延传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-disrupt",
      "tactic-rally"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "commander",
    "attributes": [
      79,
      68,
      83,
      93,
      52,
      72
    ],
    "availableFromYear": 200,
    "bio": "字仲邈，南郡枝江人。兄笃于乡里聚部曲数百，笃卒后刘表命峻摄众，建安年间自保于荆南。表卒即率众归刘备，授中郎将。备还攻刘璋时，留峻以数百人孤守葭萌城，面对扶禁、向存万余围攻逾岁，终伺隙斩存，史赞“孤城不倾”。",
    "compatibility": 60,
    "courtesyName": "仲邈",
    "discoveryCityId": null,
    "id": "officer-040",
    "name": "霍峻",
    "nativePlace": "南郡枝江",
    "sourceRef": "《三国志·蜀书·霍峻传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-ambush"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "ruler",
    "attributes": [
      36,
      55,
      50,
      56,
      62,
      68
    ],
    "availableFromYear": 200,
    "bio": "字季玉，江夏竟陵人，汉宗室刘焉幼子。兴平元年嗣父为益州牧，建安五年遣使入贡而遭张鲁割据汉中，璋杀鲁母弟以成世怨。其人宽柔暗弱，外失屏障，内乏威断，竟信张松迎刘备御鲁。建安十九年免生灵涂炭，开成都降备，迁居公安，后卒秭归。",
    "compatibility": 60,
    "courtesyName": "季玉",
    "discoveryCityId": null,
    "id": "officer-041",
    "name": "刘璋",
    "nativePlace": "江夏竟陵",
    "sourceRef": "《三国志·蜀书·刘二牧传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-heal"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      85,
      67,
      84,
      86,
      48,
      75
    ],
    "availableFromYear": 200,
    "bio": "蜀郡人，正史未载表字，出身寒门而少有胆勇，素怀志节。刘璋辟为益州从事，建安五年之际治兵巴蜀。及刘备反戈攻蜀，任与刘璝率精兵拒敌于涪，败退雒城犹与刘循力守逾年。雁桥兵败被擒，厉声称“老臣终不复事二主”，先主杀而惜之。",
    "compatibility": 60,
    "courtesyName": null,
    "discoveryCityId": null,
    "id": "officer-042",
    "name": "张任",
    "nativePlace": "蜀郡",
    "sourceRef": "《三国志·蜀书·先主传》注引《益部耆旧杂记》",
    "tacticIds": [
      "tactic-repair",
      "tactic-ambush",
      "tactic-rockfall"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      56,
      86,
      80,
      72,
      84,
      76
    ],
    "availableFromYear": 200,
    "bio": "字公衡，巴西阆中人。建安年间历任郡吏，州牧刘璋召为主簿。张松请迎刘备，权深谏“一国不容二君”，反被外放广汉长。璋降后归备，夷陵之役督江北水军，退路断绝乃北降曹魏，文帝赞比陈平、韩信；先主则叹“我负黄权，权不负我”。",
    "compatibility": 68,
    "courtesyName": "公衡",
    "discoveryCityId": null,
    "id": "officer-043",
    "name": "黄权",
    "nativePlace": "巴西阆中",
    "sourceRef": "《三国志·蜀书·黄权传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-flood",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      36,
      78,
      52,
      60,
      91,
      82
    ],
    "availableFromYear": 200,
    "bio": "字幼宰，南郡枝江人。汉末率宗族西迁避乱，建安年间获刘璋用为牛鞞、江原长及成都令。蜀土奢靡，和躬行节俭、恶衣蔬食，豪强惮之请调，吏民数千相携乞留。迁益州太守，抚南中蛮夷唯务诚心。后辅诸葛亮并署府事，与亮交好如兄弟。",
    "compatibility": 68,
    "courtesyName": "幼宰",
    "discoveryCityId": null,
    "id": "officer-044",
    "name": "董和",
    "nativePlace": "南郡枝江",
    "sourceRef": "《三国志·蜀书·董和传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-heal",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      83,
      66,
      81,
      85,
      50,
      77
    ],
    "availableFromYear": 200,
    "bio": "《华阳国志》载为巴郡临江人，正史不传其字，久仕刘璋领巴郡太守。建安五年之际守御川东要地，及刘备入蜀，颜独抚心叹为“独坐穷山，放虎自卫”。江州被张飞击破生擒，颜正色斥曰“但有断头将军，无有降将军”，飞壮其节而礼为宾客。",
    "compatibility": 62,
    "courtesyName": null,
    "discoveryCityId": null,
    "id": "officer-045",
    "name": "严颜",
    "nativePlace": "巴郡临江",
    "sourceRef": "《三国志·蜀书·张飞传》及《华阳国志》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rockfall",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      76,
      64,
      82,
      80,
      60,
      74
    ],
    "availableFromYear": 200,
    "bio": "《三国志》名壹，字子远，陈留人。少丧父，以父与刘焉有旧，随焉入蜀，建安间历仕刘焉、刘璋父子。后率众于涪城迎战刘备败降，其妹亦适先主为穆皇后。蜀汉建国后官至车骑将军，镇汉中、督北伐，然陈寿以“失其行事”惜未单独列传。",
    "compatibility": 69,
    "courtesyName": "子远",
    "discoveryCityId": null,
    "id": "officer-046",
    "name": "吴懿",
    "nativePlace": "陈留郡",
    "sourceRef": "《三国志·蜀书·杨戏传》及《二主妃子传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair",
      "tactic-disrupt"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "strategist",
    "attributes": [
      74,
      91,
      87,
      76,
      88,
      77
    ],
    "availableFromYear": 200,
    "bio": "字孝直，扶风郿县人，法真之孙。建安初关中饥，与孟达入蜀依刘璋，久沉下僚，后署军议校尉。与张松谋迎刘备，定军山察夏侯渊懈怠而挥兵斩之，奇谋拟魏臣程昱、郭嘉。然不以德素称，好报私仇，诸葛亮亦惜其早卒。",
    "compatibility": 74,
    "courtesyName": "孝直",
    "discoveryCityId": null,
    "id": "officer-047",
    "name": "法正",
    "nativePlace": "扶风郿县",
    "sourceRef": "《三国志·蜀书·法正传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-feint",
      "tactic-disrupt",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      81,
      74,
      84,
      80,
      78,
      62
    ],
    "availableFromYear": 200,
    "bio": "字正方，南阳人，后改名平。早年仕荆州牧刘表，建安五年之际历任郡县以才干称；曹军入荆乃西走投刘璋，宰成都复著能名。绵竹率众降刘备后共制《蜀科》，受托孤镇守永安。惜其骄矜好争，建兴九年因督粮失期伪饰，废徙梓潼，闻亮卒发病亡。",
    "compatibility": 64,
    "courtesyName": "正方",
    "discoveryCityId": null,
    "id": "officer-048",
    "name": "李严",
    "nativePlace": "南阳郡",
    "sourceRef": "《三国志·蜀书·李严传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rockfall",
      "tactic-disrupt"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      31,
      83,
      36,
      40,
      84,
      52
    ],
    "availableFromYear": 200,
    "bio": "蜀郡成都人，旧志载其字子乔，演义则误作永年。建安五年尚在益州事刘璋，历官别驾从事。性短小放荡而识略过人，后使曹营遭怠慢，归劝璋迎刘备并献蜀中图籍，谋泄为兄张肃告发遇害。正史记其暗通内外，终启入蜀之衅。",
    "compatibility": 72,
    "courtesyName": null,
    "discoveryCityId": null,
    "id": "officer-049",
    "name": "张松",
    "nativePlace": "蜀郡成都",
    "sourceRef": "《三国志·蜀书·先主传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-disrupt"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      38,
      66,
      41,
      54,
      71,
      79
    ],
    "availableFromYear": 200,
    "bio": "广汉新都人，表字失载，事益州牧刘璋为从事。建安五年仍随璋保境西隅。后张松谋迎刘备入川，王累与黄权切言不可，竟自倒悬于州门死谏，璋一无所纳。《华阳国志》赞为忠烈，载其自刎州门，与小说撞死情节略异。",
    "compatibility": 60,
    "courtesyName": null,
    "discoveryCityId": null,
    "id": "officer-050",
    "name": "王累",
    "nativePlace": "广汉新都",
    "sourceRef": "《三国志·蜀书·刘二牧传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "ruler",
    "attributes": [
      70,
      78,
      84,
      80,
      83,
      95
    ],
    "availableFromYear": 200,
    "bio": "字玄德，涿郡涿县人，汉室宗亲，早年师事卢植。前已杀车胄据徐州，建安五年春衣带诏泄败于曹操，北投袁绍，旋南下汝南图变。为人弘毅宽厚、知人待士，陈寿评其机权干略虽不及曹公，然折而不挠终成帝业，颇有高祖风。",
    "compatibility": 80,
    "courtesyName": "玄德",
    "discoveryCityId": null,
    "id": "officer-051",
    "name": "刘备",
    "nativePlace": "涿郡涿县",
    "sourceRef": "《三国志·蜀书·先主传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-heal",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "warrior",
    "attributes": [
      97,
      75,
      92,
      91,
      68,
      88
    ],
    "availableFromYear": 200,
    "bio": "字云长，河东解县人，亡命奔涿，从刘备恩若兄弟。建安五年下邳失守被擒，白马之役策马刺颜良于万众中，解围受封汉寿亭侯，旋尽封所赐书告奔刘。世传过五关斩将非正史所载，然其水淹七军威震华夏，诚万人之敌。",
    "compatibility": 81,
    "courtesyName": "云长",
    "discoveryCityId": null,
    "id": "officer-052",
    "name": "关羽",
    "nativePlace": "河东解县",
    "sourceRef": "《三国志·蜀书·关张马黄赵传》",
    "tacticIds": [
      "tactic-flood",
      "tactic-rally",
      "tactic-disrupt"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "warrior",
    "attributes": [
      98,
      60,
      82,
      84,
      45,
      79
    ],
    "availableFromYear": 200,
    "bio": "字益德，小说多作翼德，涿郡涿县人，少与关羽共侍刘备。建安五年徐州败后随主辗转。性雄壮威猛、敬爱君子而不恤小人，正史记其长坂据水断桥瞋目横矛、义释严颜、宕渠破张郃，陈寿誉之与关羽并称虎臣。",
    "compatibility": 82,
    "courtesyName": "益德",
    "discoveryCityId": null,
    "id": "officer-053",
    "name": "张飞",
    "nativePlace": "涿郡涿县",
    "sourceRef": "《三国志·蜀书·关张马黄赵传》",
    "tacticIds": [
      "tactic-disrupt",
      "tactic-rockfall"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "warrior",
    "attributes": [
      94,
      78,
      91,
      93,
      62,
      86
    ],
    "availableFromYear": 200,
    "bio": "字子龙，常山真定人，初属公孙瓒，领兵随刘备拒袁。建安五年备奔邺城，注引《云别传》载二人重逢同床眠卧，密募数百骑南下。后历当阳抱弱、汉水营垒，持军严整沉毅，陈寿赞其强挚壮猛，并比灌滕之徒。",
    "compatibility": 79,
    "courtesyName": "子龙",
    "discoveryCityId": null,
    "id": "officer-054",
    "name": "赵云",
    "nativePlace": "常山真定",
    "sourceRef": "《三国志·蜀书·关张马黄赵传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair",
      "tactic-ambush"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "civil",
    "attributes": [
      34,
      68,
      42,
      48,
      86,
      83
    ],
    "availableFromYear": 200,
    "bio": "字子仲，东海朐县人，祖世货殖而资产巨亿，初为陶谦别驾。建安五年追随刘备患难相依。昔备遭吕布袭破，竺进妹为夫人，倾奴客二千与金银济军，赖以复振。入蜀拜安汉将军，班居军师之右，以雍容敦雅见重。",
    "compatibility": 79,
    "courtesyName": "子仲",
    "discoveryCityId": null,
    "id": "officer-055",
    "name": "糜竺",
    "nativePlace": "东海朐县",
    "sourceRef": "《三国志·蜀书·许麋孙简伊秦传》",
    "tacticIds": [
      "tactic-heal",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      37,
      74,
      38,
      45,
      76,
      80
    ],
    "availableFromYear": 200,
    "bio": "字宪和，涿郡人，正史未详其县，少与刘备友善，常随周旋。建安五年伴备经徐州北上冀地，屡作游说宾客。性简傲跌宕、好讽议而无拘束，蜀中旱岁禁酒尝巧譬释囚；围城之际又单车说降刘璋，尤显通变机锋。",
    "compatibility": 83,
    "courtesyName": "宪和",
    "discoveryCityId": null,
    "id": "officer-056",
    "name": "简雍",
    "nativePlace": "涿郡",
    "sourceRef": "《三国志·蜀书·许麋孙简伊秦传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      35,
      73,
      40,
      44,
      79,
      81
    ],
    "availableFromYear": 200,
    "bio": "字公佑，北海人，经大儒郑玄荐于州，刘备领徐州时辟为从事。建安五年奉命北使袁绍结盟，协助备避地河北，复屡赴荆州联络刘表。每临危局辄能专对不辱，奔走数方而未尝失辞，入蜀迁秉忠将军，礼遇亚于糜竺。",
    "compatibility": 78,
    "courtesyName": "公佑",
    "discoveryCityId": null,
    "id": "officer-057",
    "name": "孙乾",
    "nativePlace": "北海",
    "sourceRef": "《三国志·蜀书·许麋孙简伊秦传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-heal"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      93,
      76,
      94,
      91,
      58,
      81
    ],
    "availableFromYear": 200,
    "bio": "字文远，雁门马邑人，本姓聂，早岁从吕布，下邳降曹拜中郎将。建安五年偕关羽解白马围，复破袁军于延津。后镇合肥逍遥津，以八百锐卒晨袭孙权十万之众，世传江东小儿闻其名辄止夜啼，陈寿列五子良将之首。",
    "compatibility": 34,
    "courtesyName": "文远",
    "discoveryCityId": null,
    "id": "officer-058",
    "name": "张辽",
    "nativePlace": "雁门马邑",
    "sourceRef": "《三国志·魏书·张乐于张徐传》",
    "tacticIds": [
      "tactic-disrupt",
      "tactic-ambush",
      "tactic-rally"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "commander",
    "attributes": [
      89,
      70,
      91,
      90,
      55,
      72
    ],
    "availableFromYear": 200,
    "bio": "字公明，河东杨县人，初为郡吏，随杨奉归曹操。建安五年从破颜良、文丑，拜偏将军，复偕史涣焚袁绍运车于故市，功最封都亭侯。性俭约慎密，樊城之役长驱破关羽鹿角，曹公尝叹军容肃然，有周亚夫之风。",
    "compatibility": 31,
    "courtesyName": "公明",
    "discoveryCityId": null,
    "id": "officer-059",
    "name": "徐晃",
    "nativePlace": "河东杨县",
    "sourceRef": "《三国志·魏书·张乐于张徐传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rally",
      "tactic-disrupt"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      80,
      68,
      85,
      87,
      52,
      57
    ],
    "availableFromYear": 200,
    "bio": "字文则，泰山巨平人，自鲍信旧部归曹操，最以毅重知名。建安五年官渡前夕奉命独守延津拒袁绍，复屯原武破杜氏津别营，迁裨将军。平生御众整严、临敌不挠，惜晚年樊城遇潦降于关羽，陈寿深慨其克终之难。",
    "compatibility": 27,
    "courtesyName": "文则",
    "discoveryCityId": null,
    "id": "officer-060",
    "name": "于禁",
    "nativePlace": "泰山巨平",
    "sourceRef": "《三国志·魏书·张乐于张徐传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rockfall"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      72,
      100,
      96,
      82,
      98,
      94
    ],
    "availableFromYear": 200,
    "bio": "字孔明，琅邪阳都人，随叔父玄南赴荆州，隐居隆中躬耕。建安五年时年弱冠，与徐庶等游学，独观大略，每自比管仲乐毅。后三顾出山，联吴抗曹、定鼎巴蜀，治政严明竭忠尽节，陈寿推为识治良才、管萧亚匹。",
    "compatibility": 80,
    "courtesyName": "孔明",
    "discoveryCityId": "city-013",
    "id": "officer-061",
    "name": "诸葛亮",
    "nativePlace": "琅邪阳都",
    "sourceRef": "《三国志·蜀书·诸葛亮传》",
    "tacticIds": [
      "tactic-fire",
      "tactic-flood",
      "tactic-ambush",
      "tactic-rally",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      65,
      96,
      92,
      78,
      93,
      82
    ],
    "availableFromYear": 201,
    "bio": "字仲达，河内温县人，出世族名门，少有奇节、聪朗多大略。建安五年蛰居乡里，次年郡举上计掾，司空曹操闻而辟之，遂托风痹坚卧不动以避。后迫出仕，累掌军政，善忍能断，晋史称其明决用兵若神，终奠晋基。",
    "compatibility": 30,
    "courtesyName": "仲达",
    "discoveryCityId": "city-002",
    "id": "officer-062",
    "name": "司马懿",
    "nativePlace": "河内温县",
    "sourceRef": "《晋书·宣帝纪》",
    "tacticIds": [
      "tactic-fire",
      "tactic-feint",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      68,
      95,
      86,
      72,
      80,
      79
    ],
    "availableFromYear": 200,
    "bio": "字士元，南郡襄阳人，叔父德公目之为凤雏。建安五年尚居荆州未仕，少朴钝未显，后谒司马徽清谈竟日，始获南州士冠之誉。继任郡功曹，送周瑜丧名动江东，归刘备为军师中郎将，惜围雒城中流矢卒，年三十六。",
    "compatibility": 78,
    "courtesyName": "士元",
    "discoveryCityId": "city-013",
    "id": "officer-063",
    "name": "庞统",
    "nativePlace": "南郡襄阳",
    "sourceRef": "《三国志·蜀书·庞统法正传》",
    "tacticIds": [
      "tactic-fire",
      "tactic-feint",
      "tactic-disrupt",
      "tactic-ambush"
    ],
    "troopType": "archer"
  },
  {
    "archetype": "strategist",
    "attributes": [
      66,
      89,
      78,
      72,
      76,
      82
    ],
    "availableFromYear": 200,
    "bio": "字元直，颍川人，本名福，少好任侠击剑，犯法乃更名。建安五年时已避乱荆州，折节精学，独信诸葛亮比管乐之志。后见刘备于新野力荐卧龙，操南征获庶母，庶辞归魏，正史载仕至御史中丞，并非终岁缄默。",
    "compatibility": 77,
    "courtesyName": "元直",
    "discoveryCityId": "city-016",
    "id": "officer-064",
    "name": "徐庶",
    "nativePlace": "颍川",
    "sourceRef": "《三国志·蜀书·诸葛亮传》注引《魏略》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-feint",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "admiral",
    "attributes": [
      82,
      86,
      89,
      84,
      80,
      75
    ],
    "availableFromYear": 200,
    "bio": "字子明，汝南富陂人。建安五年孙权统事，拟并小将部曲，蒙赊置绛衣严整军容，反获赏识增兵。初疏经史，经权劝学后博览群籍，鲁肃过寻阳叹“非复吴下阿蒙”。后代肃领兵，正史载其白衣渡江袭取荆州，终擒关羽，谋勇兼资。",
    "compatibility": 94,
    "courtesyName": "子明",
    "discoveryCityId": "city-009",
    "id": "officer-065",
    "name": "吕蒙",
    "nativePlace": "汝南富陂",
    "sourceRef": "《三国志·吴书·吕蒙传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-feint",
      "tactic-rally",
      "tactic-repair"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "admiral",
    "attributes": [
      70,
      95,
      91,
      79,
      86,
      82
    ],
    "availableFromYear": 201,
    "bio": "字伯言，吴郡吴县人，本名议。建安五年方年十八，未入仕途，至建安八年始辟孙权幕府。夷陵之役初为宿将轻视，逊持重待机，火攻连营大破刘备，又于石亭败曹休，出将入相。陈寿赞其“庶几社稷之臣”，终因卷入储争忧愤而卒。",
    "compatibility": 92,
    "courtesyName": "伯言",
    "discoveryCityId": "city-009",
    "id": "officer-066",
    "name": "陆逊",
    "nativePlace": "吴郡吴县",
    "sourceRef": "《三国志·吴书·陆逊传》",
    "tacticIds": [
      "tactic-fire",
      "tactic-feint",
      "tactic-rally"
    ],
    "troopType": "archer"
  },
  {
    "archetype": "admiral",
    "attributes": [
      91,
      72,
      82,
      80,
      38,
      83
    ],
    "availableFromYear": 200,
    "bio": "字兴霸，巴郡临江人。早岁任侠游于巴蜀荆楚，建安五年尚滞荆州依附黄祖，久未见用，后赖苏飞举荐脱身归吴。屡助东吴破黄祖、争南郡，濡须口百骑夜袭曹营震慑敌军。孙权嘉其“孟德有张辽，孤有兴霸”，轻财重义，勇毅冠江表。",
    "compatibility": 87,
    "courtesyName": "兴霸",
    "discoveryCityId": "city-014",
    "id": "officer-067",
    "name": "甘宁",
    "nativePlace": "巴郡临江",
    "sourceRef": "《三国志·吴书·甘宁传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-disrupt",
      "tactic-rally"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "warrior",
    "attributes": [
      96,
      65,
      86,
      88,
      48,
      84
    ],
    "availableFromYear": 200,
    "bio": "字孟起，扶风茂陵人，汉伏波将军马援之后。建安五年随父马腾经略关陇，寻助钟繇讨破郭援。后与韩遂拒曹失利于渭南，转投张鲁复归刘备，兵临成都迫降刘璋。诸葛亮称其兼资文武，素得羌胡心，然晚岁孤寓蜀中，常怀危惧。",
    "compatibility": 72,
    "courtesyName": "孟起",
    "discoveryCityId": "city-003",
    "id": "officer-068",
    "name": "马超",
    "nativePlace": "扶风茂陵",
    "sourceRef": "《三国志·蜀书·马超传》",
    "tacticIds": [
      "tactic-disrupt",
      "tactic-rally"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "commander",
    "attributes": [
      84,
      61,
      80,
      78,
      60,
      82
    ],
    "availableFromYear": 200,
    "bio": "字寿成，扶风茂陵人，自云伏波裔孙。灵帝末起兵凉州，与韩遂结盟而时相攻伐。建安五年受钟繇调解归附朝廷，七年遣子助讨河东。十三年偕二子入邺拜卫尉，然建安十七年坐马超反曹夷三族，西凉旧部由此星散。",
    "compatibility": 74,
    "courtesyName": "寿成",
    "discoveryCityId": "city-003",
    "id": "officer-069",
    "name": "马腾",
    "nativePlace": "扶风茂陵",
    "sourceRef": "《三国志·蜀书·马超传》注引",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "warrior",
    "attributes": [
      93,
      63,
      84,
      89,
      40,
      70
    ],
    "availableFromYear": 200,
    "bio": "字令明，南安狟道人。建安五年事马腾，征讨叛羌常先陷阵。随钟繇破高干与郭援时，正史载其亲斩郭援首级。后从马超入汉中，复降曹操。襄樊援曹仁，常乘白马，关羽军皆惮之；水淹七军矢中额犹力战，被执不屈而死节。",
    "compatibility": 34,
    "courtesyName": "令明",
    "discoveryCityId": "city-003",
    "id": "officer-070",
    "name": "庞德",
    "nativePlace": "南安狟道",
    "sourceRef": "《三国志·魏书·庞德传》",
    "tacticIds": [
      "tactic-disrupt",
      "tactic-repair"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "strategist",
    "attributes": [
      58,
      97,
      82,
      70,
      81,
      80
    ],
    "availableFromYear": 200,
    "bio": "字文和，武威姑臧人。尝佐李傕反攻长安，后参张绣帷幄。建安四年末劝绣舍袁归曹，官渡战前复断曹操必胜，拜执金吾。一生深沉晦迹，立储之议一言定乾坤。陈寿评其“算无遗策，良、平之亚”，魏文帝朝官至太尉，善终高寿。",
    "compatibility": 30,
    "courtesyName": "文和",
    "discoveryCityId": "city-001",
    "id": "officer-071",
    "name": "贾诩",
    "nativePlace": "武威姑臧",
    "sourceRef": "《三国志·魏书·贾诩传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-disrupt",
      "tactic-ambush"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      86,
      69,
      79,
      81,
      42,
      72
    ],
    "availableFromYear": 200,
    "bio": "武威祖厉人，骠骑将军张济族子。初据宛城，建安二年降曹而复叛，夜袭中军，致曹昂与典韦战殁。建安四年末从贾诩计率众归曹，曹操释嫌欢宴、结为姻亲，拜扬武将军。五年官渡力战有功迁破羌将军，十二年北征乌桓途中病逝。",
    "compatibility": 35,
    "courtesyName": null,
    "discoveryCityId": "city-002",
    "id": "officer-072",
    "name": "张绣",
    "nativePlace": "武威祖厉",
    "sourceRef": "《三国志·魏书·张绣传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-disrupt"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "warrior",
    "attributes": [
      88,
      58,
      83,
      86,
      44,
      68
    ],
    "availableFromYear": 200,
    "bio": "字文谦，阳平卫国人。正史载其容貌短小而胆烈过人，初募乡里从曹操征伐，每战辄先登陷阵。建安五年随拒袁绍，官渡力战斩淳于琼，后复破袁谭、袁尚于黎阳。晚岁与张辽、李典协守合肥，以骁果著称，名列魏室五子良将。",
    "compatibility": 24,
    "courtesyName": "文谦",
    "discoveryCityId": "city-001",
    "id": "officer-073",
    "name": "乐进",
    "nativePlace": "阳平卫国",
    "sourceRef": "《三国志·魏书·乐进传》",
    "tacticIds": [
      "tactic-disrupt",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      79,
      79,
      83,
      84,
      64,
      77
    ],
    "availableFromYear": 200,
    "bio": "字曼成，山阳钜野人。少好儒学而本不乐兵，然从父李乾死于吕布之难，遂率宗族部曲归曹。建安五年官渡相持时督运粮道，又尝料敌防伏护友军。合肥之役不计私怨、与张辽齐心破吴，敬贤谦下，军中称其长者。",
    "compatibility": 26,
    "courtesyName": "曼成",
    "discoveryCityId": "city-001",
    "id": "officer-074",
    "name": "李典",
    "nativePlace": "山阳钜野",
    "sourceRef": "《三国志·魏书·李典传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "archer"
  },
  {
    "archetype": "warrior",
    "attributes": [
      84,
      56,
      77,
      85,
      46,
      66
    ],
    "availableFromYear": 200,
    "bio": "字子廉，沛国谯县人，曹操从弟。讨董卓败于荥阳时让马救主，誓言“天下可无洪，不可无公”。建安五年护持许都及官渡诸务，后于下辩击破吴兰。然家富而性甚悭吝，又因旧隙忤曹丕，至文帝朝几蹈死刑，赖卞太后力救得免。",
    "compatibility": 22,
    "courtesyName": "子廉",
    "discoveryCityId": "city-001",
    "id": "officer-075",
    "name": "曹洪",
    "nativePlace": "沛国谯县",
    "sourceRef": "《三国志·魏书·曹洪传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "commander",
    "attributes": [
      68,
      81,
      84,
      90,
      82,
      71
    ],
    "availableFromYear": 200,
    "bio": "字伯宁，山阳昌邑人。初任许令，执法无所避，尝收曹洪犯法宾客，抢在曹操敕前立斩，声震朝野。建安五年拜汝南太守，安抚流民、稳固腹心。后劝曹仁坚守樊城，又议筑合肥新城并焚吴攻具，晚年进位太尉，刚毅守正。",
    "compatibility": 25,
    "courtesyName": "伯宁",
    "discoveryCityId": "city-022",
    "id": "officer-076",
    "name": "满宠",
    "nativePlace": "山阳昌邑",
    "sourceRef": "《三国志·魏书·满宠传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-fire",
      "tactic-rockfall"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      44,
      91,
      72,
      62,
      84,
      74
    ],
    "availableFromYear": 200,
    "bio": "字子扬，淮南成德人，汉光武帝后裔。弱冠即手刃江淮豪强郑宝，并其众归刘勋，勋败始投曹操。建安五年前后渐预机密，善揣敌情，尝劝平汉中后乘势取蜀，亦屡料吴蜀变故而中。历佐曹魏三世，世传官渡造霹雳车实未载本传。",
    "compatibility": 29,
    "courtesyName": "子扬",
    "discoveryCityId": "city-002",
    "id": "officer-077",
    "name": "刘晔",
    "nativePlace": "淮南成德",
    "sourceRef": "《三国志·魏书·刘晔传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-disrupt",
      "tactic-ambush"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      38,
      80,
      62,
      64,
      92,
      82
    ],
    "availableFromYear": 200,
    "bio": "字孝先，陈留平丘人。初避乱拟赴荆州，闻刘表政乖而归曹操，献策“奉天子以令不臣，修耕植，畜军资”。建安年间与崔琰共典选举，所举咸取清正勤勉之士，朝野风俗顿肃。生平俭约如布衣，后因替崔琰申辩获罪免官。",
    "compatibility": 32,
    "courtesyName": "孝先",
    "discoveryCityId": "city-001",
    "id": "officer-078",
    "name": "毛玠",
    "nativePlace": "陈留平丘",
    "sourceRef": "《三国志·魏书·毛玠传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      83,
      68,
      83,
      82,
      58,
      76
    ],
    "availableFromYear": 200,
    "bio": "字宣高，泰山华县人。早年随陶谦讨黄巾，后结吴敦、孙观等雄踞泰山，尝助吕布抗曹。徐州破后归附，拜琅邪相，建安五年专镇青徐以固东境、纾官渡决战之忧。此后数拒吴兵于淮上，封良成侯，历事曹魏三世而善终。",
    "compatibility": 33,
    "courtesyName": "宣高",
    "discoveryCityId": "city-023",
    "id": "officer-079",
    "name": "臧霸",
    "nativePlace": "泰山华县",
    "sourceRef": "《三国志·魏书·臧霸传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-disrupt",
      "tactic-repair"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "civil",
    "attributes": [
      56,
      87,
      79,
      76,
      89,
      85
    ],
    "availableFromYear": 200,
    "bio": "字元龙，下邳淮浦人。早佐父陈珪周旋刘备、吕布间，阴为内应助曹操克徐州，拜广陵太守。建安五年前后守匡琦城，注引《先贤行状》载其积薪举火疑兵退吴；任内兴修陂塘甚得民心。后患胸中虫疾，华佗一时治愈，三年复发遂卒。",
    "compatibility": 60,
    "courtesyName": "元龙",
    "discoveryCityId": "city-021",
    "id": "officer-080",
    "name": "陈登",
    "nativePlace": "下邳淮浦",
    "sourceRef": "《三国志·魏书·吕布传》附",
    "tacticIds": [
      "tactic-fire",
      "tactic-feint",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      85,
      67,
      86,
      88,
      54,
      77
    ],
    "availableFromYear": 200,
    "bio": "字叔至，汝南人。建安年间随刘备转战豫州，常督宿卫精锐“白毦”护持中军，名位仅次于赵云，世称忠勇。诸葛亮北伐之际，以护军、征西将军镇守永安，控扼峡江东门。正史载其忠克刚毅，《季汉辅臣赞》比肩赵云，许为猛将之烈。",
    "compatibility": 80,
    "courtesyName": "叔至",
    "discoveryCityId": "city-022",
    "id": "officer-081",
    "name": "陈到",
    "nativePlace": "汝南郡",
    "sourceRef": "《三国志·蜀书·杨戏传》《三国志·蜀书·李严传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "admiral",
    "attributes": [
      85,
      76,
      87,
      86,
      52,
      74
    ],
    "availableFromYear": 200,
    "bio": "字文向，琅邪莒县人。因中原乱起避居江东，建安五年孙权统事，授别部司马、柴桑长，领五百人拒御黄祖，曾以不足二百卒击溃黄射数千之师。黄武三年曹丕临广陵欲渡，徐盛献计筑围设假楼、江中浮船以为疑城，魏军惊叹撤兵，功显江表。",
    "compatibility": 91,
    "courtesyName": "文向",
    "discoveryCityId": "city-009",
    "id": "officer-082",
    "name": "徐盛",
    "nativePlace": "琅邪莒县",
    "sourceRef": "《三国志·吴书·徐盛传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-repair",
      "tactic-flood"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "civil",
    "attributes": [
      28,
      86,
      56,
      52,
      91,
      84
    ],
    "availableFromYear": 200,
    "bio": "字子纲，广陵人，与张昭齐名，江东并称“二张”。建安五年孙策遇刺薨逝时，张纮正在许都奉使，曹操欲乘丧南伐，遂力谏止之，寻外迁会稽东部都尉得以归吴。其后建言迁都秣陵以成王业，文采斐然，裴注引《吴书》载陈琳自叹“小巫见大巫”。",
    "compatibility": 90,
    "courtesyName": "子纲",
    "discoveryCityId": "city-010",
    "id": "officer-083",
    "name": "张纮",
    "nativePlace": "广陵郡",
    "sourceRef": "《三国志·吴书·张纮传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "admiral",
    "attributes": [
      71,
      79,
      84,
      78,
      83,
      76
    ],
    "availableFromYear": 200,
    "bio": "字子衡，汝南细阳人。早年避乱寿春，携门客百人归附孙策，随平江东。建安五年孙策卒后，历讨江夏、鄱阳，统兵严整，尝与孙策从容对弈论纪纲。初典财计，孙权私求用度亦须禀白乃允；孙权掌政后遂以忠公见信，舍周谷而重用之，终拜大司马。",
    "compatibility": 92,
    "courtesyName": "子衡",
    "discoveryCityId": "city-009",
    "id": "officer-084",
    "name": "吕范",
    "nativePlace": "汝南细阳",
    "sourceRef": "《三国志·吴书·吕范传》",
    "tacticIds": [
      "tactic-flood",
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "civil",
    "attributes": [
      34,
      86,
      71,
      64,
      90,
      88
    ],
    "availableFromYear": 200,
    "bio": "字子瑜，琅邪阳都人，诸葛亮之兄。建安五年避中原战乱渡江，由弘咨荐于孙权，待以上宾。奉使蜀汉时公私分明，与弟相会退无私面，深得孙权信重，历大将军、左护军。正史称其有容貌思度，临大事稍嫌迟缓，然待人宽厚无猜，堪称江东长者。",
    "compatibility": 90,
    "courtesyName": "子瑜",
    "discoveryCityId": "city-010",
    "id": "officer-085",
    "name": "诸葛瑾",
    "nativePlace": "琅邪阳都",
    "sourceRef": "《三国志·吴书·诸葛瑾传》",
    "tacticIds": [
      "tactic-rally",
      "tactic-repair"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      24,
      85,
      52,
      58,
      94,
      85
    ],
    "availableFromYear": 200,
    "bio": "字元叹，吴郡吴县人，少从蔡邕学琴书，甚获赏识。建安五年孙权领会稽太守，命顾雍为丞，行太守事，讨除寇贼，郡境肃然。黄武四年拜丞相，前后在相位十九年。正史载其寡言不饮，孙权尝赞“顾君不言，言必有中”，以沉静雅量镇抚江左。",
    "compatibility": 93,
    "courtesyName": "元叹",
    "discoveryCityId": "city-009",
    "id": "officer-086",
    "name": "顾雍",
    "nativePlace": "吴郡吴县",
    "sourceRef": "《三国志·吴书·顾雍传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      48,
      84,
      72,
      68,
      89,
      83
    ],
    "availableFromYear": 200,
    "bio": "字子山，临淮淮阴人。建安年间避乱江东，与广陵卫旌种瓜自给，昼勤四体而夜诵经传；虽遇豪族焦矫慢待，仍淡然处之。后应孙权征辟，出刺交州，招怀士燮、安辑岭表，复督西陵二十年，终继陆逊为丞相。正史评其宽弘得众，喜怒不形于色。",
    "compatibility": 91,
    "courtesyName": "子山",
    "discoveryCityId": "city-010",
    "id": "officer-087",
    "name": "步骘",
    "nativePlace": "临淮淮阴",
    "sourceRef": "《三国志·吴书·步骘传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-ambush",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      45,
      90,
      58,
      56,
      74,
      62
    ],
    "availableFromYear": 200,
    "bio": "字仲翔，会稽余姚人。初任会稽太守王朗功曹，后归孙策，待以交友之礼。建安五年孙策薨逝，时为富春长的虞翻恐邻县山民趁变，独留城中制服行丧，各县咸效之。性刚直好犯颜，晚岁徙交州仍讲学不倦，所著《易注》获孔融赞为探赜穷通。",
    "compatibility": 88,
    "courtesyName": "仲翔",
    "discoveryCityId": "city-011",
    "id": "officer-088",
    "name": "虞翻",
    "nativePlace": "会稽余姚",
    "sourceRef": "《三国志·吴书·虞翻传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-heal",
      "tactic-disrupt"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "admiral",
    "attributes": [
      86,
      52,
      79,
      85,
      36,
      72
    ],
    "availableFromYear": 200,
    "bio": "字元代，会稽余姚人，身长八尺，武力过人。孙策入郡时迎拜高迁亭，擢为门下贼曹；建安十三年从孙权征黄祖，与凌统各率百人披重甲突入敌阵，董袭挥刀断两绁，纵吴军破江夏斩黄祖。后督五楼船镇守濡须，遇夜暴风船覆，斥绝救呼而死节。",
    "compatibility": 93,
    "courtesyName": "元代",
    "discoveryCityId": "city-011",
    "id": "officer-089",
    "name": "董袭",
    "nativePlace": "会稽余姚",
    "sourceRef": "《三国志·吴书·董袭传》",
    "tacticIds": [
      "tactic-disrupt",
      "tactic-repair"
    ],
    "troopType": "naval"
  },
  {
    "archetype": "commander",
    "attributes": [
      82,
      74,
      88,
      84,
      68,
      79
    ],
    "availableFromYear": 200,
    "bio": "字公苗，会稽山阴人，早年任剡县长，诛除豪猾，威振山越。建安五年后，贺齐率部深入闽浙险阻，先后平定侯官、建安、黟歙等地叛众，析置新县、开拓郡境。正史称其性奢绮尤重军容，兵甲弓弩皆精良无比，在东吴平越诸将中战功居首。",
    "compatibility": 94,
    "courtesyName": "公苗",
    "discoveryCityId": "city-011",
    "id": "officer-090",
    "name": "贺齐",
    "nativePlace": "会稽山阴",
    "sourceRef": "《三国志·吴书·贺齐传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-rockfall",
      "tactic-rally"
    ],
    "troopType": "archer"
  },
  {
    "archetype": "civil",
    "attributes": [
      32,
      81,
      60,
      62,
      87,
      79
    ],
    "availableFromYear": 200,
    "bio": "字佐治，颍川阳翟人。建安五年官渡战时随兄辛评仕于袁绍，袁氏兄弟构隙后奉袁谭命求援曹操，遂留魏效力。曹丕欲徙冀州士家十万户实河南，辛毗犯颜引裾力争，终减其半。青龙二年又仗节军前制止司马懿出战，耗退蜀师，以刚正著称。",
    "compatibility": 21,
    "courtesyName": "佐治",
    "discoveryCityId": "city-005",
    "id": "officer-091",
    "name": "辛毗",
    "nativePlace": "颍川阳翟",
    "sourceRef": "《三国志·魏书·辛毗传》",
    "tacticIds": [
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "strategist",
    "attributes": [
      35,
      76,
      56,
      48,
      66,
      46
    ],
    "availableFromYear": 200,
    "bio": "字公则，颍川人，袁绍帐下谋士。建安初曾建言迎汉献帝都邺，惜袁绍未纳。建安五年官渡相持，乌巢告急时郭图力主攻打曹操本营，致使张郃、高览前线失利；图反惭其计失，诬称二人怀二心，遂逼其降曹，袁氏由是溃败，后佐袁谭亦多构隙。",
    "compatibility": 16,
    "courtesyName": "公则",
    "discoveryCityId": "city-006",
    "id": "officer-092",
    "name": "郭图",
    "nativePlace": "颍川郡",
    "sourceRef": "《三国志·魏书·袁绍传》",
    "tacticIds": [
      "tactic-feint",
      "tactic-disrupt"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "ruler",
    "attributes": [
      50,
      74,
      68,
      72,
      82,
      80
    ],
    "availableFromYear": 200,
    "bio": "字公祺，沛国丰县人，五斗米道首领，初受刘焉遣取汉中。建安五年刘璋怒其不顺，尽诛其母弟，张鲁遂割据自立，自号“师君”。其政崇信宽惠，置义舍供行人取食，凡犯法者三原而后刑，雄据巴汉近三十年。建安二十年封库归曹，得享善终。",
    "compatibility": 48,
    "courtesyName": "公祺",
    "discoveryCityId": "city-020",
    "id": "officer-093",
    "name": "张鲁",
    "nativePlace": "沛国丰县",
    "sourceRef": "《三国志·魏书·张鲁传》",
    "tacticIds": [
      "tactic-heal",
      "tactic-repair",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "commander",
    "attributes": [
      78,
      66,
      80,
      79,
      54,
      72
    ],
    "availableFromYear": 200,
    "bio": "本名淳，字元俭，襄阳人。正史不载其出身黄巾，早年实为关羽主簿。建安二十四年荆州失守后一度没吴，乃思归先主，遂诈死携老母昼夜西行，于秭归得见刘备，拜宜都太守。后历阴平太守、右车骑将军，以果烈称，尝引古训规劝姜维慎战。",
    "compatibility": 82,
    "courtesyName": "元俭",
    "discoveryCityId": "city-013",
    "id": "officer-094",
    "name": "廖化",
    "nativePlace": "襄阳郡",
    "sourceRef": "《三国志·蜀书·宗预传》",
    "tacticIds": [
      "tactic-ambush",
      "tactic-rally"
    ],
    "troopType": "mobile"
  },
  {
    "archetype": "civil",
    "attributes": [
      22,
      83,
      40,
      42,
      78,
      76
    ],
    "availableFromYear": 200,
    "bio": "字孔璋，广陵射阳人，“建安七子”之一。初仕大将军何进主簿，后避乱河北归袁绍。建安五年官渡前夕，撰《为袁绍檄豫州》痛斥曹操，词锋犀利。袁氏既败，曹操惜其文才不罪，授司空军谋祭酒；注引《典略》载其归曹后作檄反愈曹操头风。",
    "compatibility": 18,
    "courtesyName": "孔璋",
    "discoveryCityId": "city-005",
    "id": "officer-095",
    "name": "陈琳",
    "nativePlace": "广陵射阳",
    "sourceRef": "《三国志·魏书·王粲传》",
    "tacticIds": [
      "tactic-disrupt",
      "tactic-rally"
    ],
    "troopType": "guard"
  },
  {
    "archetype": "civil",
    "attributes": [
      35,
      92,
      40,
      62,
      83,
      88
    ],
    "availableFromYear": 200,
    "bio": "字元化，沛国谯县人，汉末精绝医家，兼通经学而耻以医为业。建安年间游医徐沛，善针灸与剖腹外科，创制麻沸散以行麻醉，又仿虎鹿熊猿鸟编五禽戏强身。后为曹操召治头风，托故屡违不归，遭疑忌下狱死；狱中欲传医卷未果，遂索火焚毁。",
    "compatibility": 50,
    "courtesyName": "元化",
    "discoveryCityId": "city-001",
    "id": "officer-096",
    "name": "华佗",
    "nativePlace": "沛国谯县",
    "sourceRef": "《三国志·魏书·华佗传》",
    "tacticIds": [
      "tactic-heal",
      "tactic-rally"
    ],
    "troopType": "guard"
  }
];

// Only births with explicit historical dates are included; missing officers are exempt from aging checks.
export const officerBirthYears: Readonly<Record<string, number>> = {
  'officer-001': 155, 'officer-011': 154, 'officer-021': 182, 'officer-035': 147,
  'officer-051': 161, 'officer-052': 160, 'officer-061': 181,
};

export const historicalRoster = historicalRosterV2.map((entry) => [entry.name, entry.courtesyName ?? undefined, entry.archetype, entry.bio, entry.troopType, entry.attributes] as const);

export function historicalMetadata([, courtesyName, archetype, bio]: readonly [string, string | undefined, OfficerArchetype, string, TroopType, readonly [number, number, number, number, number, number]]): Pick<Officer, 'courtesyName' | 'archetype' | 'bio'> { return { ...(courtesyName ? { courtesyName } : {}), archetype, bio }; }
