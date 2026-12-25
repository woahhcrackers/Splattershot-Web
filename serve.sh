#!/bin/sh
# ./serve.sh [port] serves this folder to this computer only, needs nothing but perl
cd "$(dirname "$0")" || exit 1
# run from the source folder, serve the built site instead
[ -f splattershot.js ] || cd ../work/web-dist || exit 1
exec perl -MIO::Socket::INET -e '
my $port = shift;
my $s = IO::Socket::INET->new(LocalAddr => "127.0.0.1", LocalPort => $port, Listen => 64, ReuseAddr => 1) or die "port $port: $!\n";
$SIG{CHLD} = $SIG{PIPE} = "IGNORE";
$| = 1;
print "open http://127.0.0.1:$port/\n";
my %type = (html => "text/html; charset=utf-8", js => "text/javascript", wasm => "application/wasm", css => "text/css", ttf => "font/ttf", json => "application/json");
while (1) {
    my $c = $s->accept or next;
    if (fork) { close $c; next }
    my ($how, $path) = (<$c> // "") =~ m{^(GET|HEAD) /([^ ?#]*)};
    my %head;
    while (defined(my $line = <$c>)) { last if $line =~ /^\r?$/; $head{lc $1} = $2 if $line =~ /^([^:]+):\s*(.*?)\s*$/ }
    my $f;
    if (defined $path) {
        $path =~ s/%([0-9a-fA-F]{2})/chr hex $1/ge;
        $path = "index.html" if $path eq "";
        # nothing outside this folder
        open($f, "<", $path) if $path !~ m{\.\.|^[/\\]|:|\0} && -f $path;
    }
    binmode $c;
    if (!$f) { print $c "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"; exit }
    my $gz = ($head{"accept-encoding"} // "") =~ /\bgzip\b/ && -f "$path.gz" && (stat _)[9] >= (stat $f)[9] && open($f, "<", "$path.gz");
    binmode $f;
    my ($size, $time) = (stat $f)[7, 9];
    my $tag = sprintf "\"%x-%x%s\"", $size, $time, $gz ? "-gz" : "";
    my $same = ($head{"if-none-match"} // "") eq $tag;
    my ($ext) = $path =~ /\.(\w+)$/;
    print $c $same ? "HTTP/1.1 304 Not Modified" : "HTTP/1.1 200 OK\r\nContent-Length: $size", "\r\nContent-Type: ", $type{$ext // ""} // "application/octet-stream",
        $gz ? "\r\nContent-Encoding: gzip" : "", "\r\nETag: $tag\r\nCache-Control: no-cache\r\nVary: Accept-Encoding",
        "\r\nCross-Origin-Opener-Policy: same-origin\r\nCross-Origin-Embedder-Policy: require-corp\r\nConnection: close\r\n\r\n";
    my $buf;
    if ($how eq "GET" && !$same) { print $c $buf while read($f, $buf, 1 << 20) }
    exit;
}
' "${1:-8795}"
