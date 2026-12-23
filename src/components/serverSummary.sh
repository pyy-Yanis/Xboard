export LC_ALL=C
printf 'Host\t%s\t%s\t%s\t%s\n' "$(uname -n)" "$(uname -s)" "$(uname -r)" "$(uname -m)"
if [ -r /etc/os-release ]; then
  awk -F'"' '/^PRETTY_NAME=/{print "OS\t" $2; exit}' /etc/os-release
elif [ -r /etc/redhat-release ]; then
  printf 'OS\t%s\n' "$(head -1 /etc/redhat-release)"
fi
if [ -r /proc/stat ]; then
  awk '{printf "Up\t%d\n",$1}' /proc/uptime
  awk '{printf "Load\t%s\t%s\t%s\n",$1,$2,$3}' /proc/loadavg
  awk -F ': *' '
    /^processor/{n++}
    /^model name|^Hardware/{name=$2}
    /^cpu MHz/{mhz=$2}
    /^cache size/{cache=$2}
    END{printf "Chip\t%s\t%d\t%s\t%s\n",name,n,mhz,cache}' /proc/cpuinfo
  awk '{v[$1]=$2}
    END{
      a=("MemAvailable:" in v)?v["MemAvailable:"]:v["MemFree:"]+v["Buffers:"]+v["Cached:"]
      printf "Memory\t%.0f\t%.0f\nSwap\t%.0f\t%.0f\n",v["MemTotal:"]*1024,a*1024,v["SwapTotal:"]*1024,v["SwapFree:"]*1024
    }' /proc/meminfo
  sample() {
    head -1 /proc/uptime
    head -1 /proc/stat
    cat /proc/net/dev 2>/dev/null
  }
  (sample; sleep 0.4; sample) | awk '
    /^[0-9]/{dt=$1-last; last=$1; count++}
    /^cpu /{
      sum=0
      for(i=2;i<=9;i++){d[i]=$i-prev[i]; sum+=d[i]; prev[i]=$i}
      if(count==2 && sum>0){
        printf "CPU\t%.1f",100*(sum-d[5]-d[6])/sum
        for(i=2;i<=9;i++)printf "\t%.1f",100*d[i]/sum
        print ""
      }
    }
    /:$/ {next}
    $1 ~ /:$/ {
      if(count==2 && dt>0 && $1 in rx){
        printf "Net\t%s\t%.0f\t%.0f\t%.0f\t%.0f\n",substr($1,1,length($1)-1),$2,$10,($2-rx[$1])/dt,($10-tx[$1])/dt
      }
      rx[$1]=$2; tx[$1]=$10
    }'
  ps -eo pid,pcpu,rss,comm --sort=-rss 2>/dev/null | awk 'NR>1 && NR<=11 {printf "Proc\t%s\t%s\t%.0f\t%s\n",$1,$2,$3*1024,$4}'
else
  printf 'Uptime\t%s\n' "$(uptime)"
fi
df -Pk 2>/dev/null | awk 'NR>1 && NR<=101 && $2+0>0 {
  path=$6; for(i=7;i<=NF;i++) path=path " " $i
  printf "Disk\t%s\t%.0f\t%.0f\t%.0f\t%s\t%s\n",$1,$2*1024,$3*1024,$4*1024,$5,path
}'
