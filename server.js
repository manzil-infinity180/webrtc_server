import express from 'express';
import cors from 'cors';
import {createServer} from 'http';
const app = express();
import {Server} from 'socket.io';
import bodyParser from 'body-parser';
const server = createServer(app);

app.use(cors({
    origin: '*',
        methods: ['GET', 'POST', 'PATCH', 'DELETE']
}));
app.use(express.json());
app.use(bodyParser.urlencoded({ extended: true }));
const io = new Server(server, {
    cors:{
        origin: '*',
        methods: ['GET', 'POST', 'PATCH', 'DELETE']
    }
});

const users  = {};
const rooms = {};
io.on('connection', (socket) => {
    console.log("Socket Connected "+ socket.id);
    socket.emit('hello',{
        greeting: 'Hello'
    });
    socket.on("disconnect", (params) => {
        Object.keys(rooms).map(meetingId => {
          rooms[meetingId].users = rooms[meetingId].users.filter(x => x !== socket.id)
        })
        delete users[socket.id];
      })
    // joining the room and setting the users
    socket.on("join", (data) => {
        const meetingId = data.meetingId;
        users[socket.id] = {
            meetingId
        }
        //  if this meetingId is not present create it
        if(!rooms[meetingId]){
            rooms[meetingId] = {
                meetingId,
                users: []
            }
        }
        rooms[meetingId].users.push(socket.id);
        console.log("User entered into the room: "+meetingId + " users : "+ socket.id);
    });

    socket.on("iceCandidate", ({candidate}) => {
        const meetingId = users[socket.id].meetingId;
        const otheruser = rooms[meetingId].users;
        otheruser.forEach((user) => {
            if(user !== socket.id){
                io.to(user).emit('iceCandidate', {
                    candidate
                });
            }
        });
    });

    socket.on('localDescription', ({description}) => {
        const meetingId = users[socket.id].meetingId;
        const otheruser = rooms[meetingId].users;

        otheruser.forEach((user) => {
            if(user !== socket.id){
                io.to(user).emit('localDescription', {
                    description
                });
            }
        });
    });

    socket.on('remoteDescription', ({description}) => {
        const meetingId = users[socket.id].meetingId;
        const otheruser = rooms[meetingId].users;

        otheruser.forEach((user) => {
            if(user !== socket.id){
                io.to(user).emit('remoteDescription', {
                    description
                });
            }
        });
    });

    socket.on('iceCandidateReply',({candidate}) => {
        const meetingId = users[socket.id].meetingId;
        const otheruser = rooms[meetingId].users;
        otheruser.forEach((user) => {
            if(user !== socket.id){
                io.to(user).emit('iceCandidateReply', {
                    candidate
                });
            }
        });
    });

    socket.on('fileOptions', (data) =>  {
        const meetingId = users[socket.id].meetingId;
        const otheruser = rooms[meetingId].users;
        console.log(data);
        otheruser.forEach((user) => {
            if(user !== socket.id){
                console.log(data);
                io.to(user).emit('fileOptions',data);
            }
        });
        
    });

});

app.get('/', (req,res) => {
    res.send("hello");
})
server.listen(5006, () => {
    console.log("Listening to port 5006");
})