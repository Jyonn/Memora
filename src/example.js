// Fictional content shared by the dynamic app and the static Pages build.
export const example = {
  id:"example", name:"周静宜", years:"1948 – 2023", visibility:"private",
  story:"外婆总提着一只藤篮绕河走。先和桥头卖菜的打招呼，再挑两把还带着水的青菜。回家路上碰到放学的我们，她便从篮底摸出一小包糖。\n\n那时我们以为，那些下午和所有的下午一样。现在想起来，最难忘的，是她在饭桌边问的那句：「饿不饿？锅里还有呢。」",
};
export const exampleCover = {asset:"zhou-portrait.webp",smallAsset:"zhou-portrait-small.webp",caption:"周静宜 · 虚构肖像",description:"一位银发女性望向侧边的光，黑白肖像。"};
export const examplePhotos = [
  {id:"canal",caption:"河边买菜",description:"一位挎着菜篮的长辈沿河而行。",asset:"archive-canal-small.webp"},
  {id:"table",caption:"一桌饭",description:"三代家人围坐在旧木窗旁吃饭。",asset:"archive-table.webp"},
  {id:"window",caption:"窗台",description:"木窗边的玻璃瓶里插着枝叶，旁边叠放着旧相片。",asset:"windowsill-small.webp"},
];
export const exampleMemories = [{author:"小满",body:"我也记得她提着篮子从河边回来。菜里总带着一点水，放在桌上就有了家的样子。",created:1713600000000}];

export const exampleYearbook = {
  example:true, year:2024, earliest:2024, latest:2024, volume:1, volumes:1,
  photos:examplePhotos.map((photo,index)=>({...photo,created:Date.UTC(2024,[3,8,11][index],12)})),
  memories:[...exampleMemories,
    {author:"阿禾",created:Date.UTC(2024,8,17),body:"今年中秋，照着你从前的样子，把碗筷放在窗边。小满忽然说，外婆做的藕夹，第一块总是给我的。我们俩为这件事争了好一会儿，后来都笑了。"},
    {author:"小满",created:Date.UTC(2024,11,22),body:"整理相册时，翻到一张没拍到你的照片。只有一扇窗，一小瓶水。那枝绿叶是你散步回来，顺手插进去的。"},
  ],
};
