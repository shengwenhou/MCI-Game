// 救護車呼號的羅馬拼音，英文與泰文共用。呼號取自臺北、新北的消防分隊，採官方英文地名
const STATION = {
  中正: 'Zhongzheng', 泉州: 'Quanzhou', 華山: 'Huashan', 城中: 'Chengzhong', 忠孝: 'Zhongxiao', 古亭: 'Guting', 雙園: 'Shuangyuan', 龍山: 'Longshan',
  萬芳: 'Wanfang', 木柵: 'Muzha', 景美: 'Jingmei', 信義: 'Xinyi', 板橋: 'Banqiao', 新店: 'Xindian', 永和: 'Yonghe', 三重: 'Sanchong',
};
export const roman = (name) => name.replace(/^(\D+)/, (x) => (STATION[x] ? `${STATION[x]} ` : x));
